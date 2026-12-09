"""Daily stock prices from BSE's public end-of-day file ("bhavcopy", UDiFF CSV format).

One file per trading day, ~4k rows: ISIN, symbol, open/high/low/close. Fetched with the
honest User-Agent; BSE serves it to scripts (checked 2026-12-09). Holidays and weekends
have no file (404), so we step back a day at a time, at most a week. A 403 means "no
scripts": stop, per the fetching rule.

Closing prices go into nav_history (same table as fund NAVs: one price series per ISIN),
and holdings move forward only, never back to an older price.
"""

from __future__ import annotations

import csv
import io
import time
import urllib.error
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

from .disclosures import http_get

URL = "https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_{d:%Y%m%d}_F_0000.CSV"


@dataclass(frozen=True)
class Close:
    isin: str
    symbol: str
    close: Decimal
    date: date


class Blocked(RuntimeError):
    """BSE refused the script (403). Fall back to a manual download; don't retry."""


def parse_bhavcopy(text: str) -> dict[str, Close]:
    """Equity rows only (FinInstrmTp STK), keyed by ISIN."""
    out: dict[str, Close] = {}
    for row in csv.DictReader(io.StringIO(text.lstrip("﻿"))):
        if row.get("FinInstrmTp") != "STK" or not row.get("ISIN"):
            continue
        try:
            px = Decimal(row["ClsPric"])
            day = date.fromisoformat(row["TradDt"])
        except (InvalidOperation, KeyError, ValueError):
            continue
        if px > 0:
            out[row["ISIN"]] = Close(row["ISIN"], row.get("TckrSymb", ""), px, day)
    return out


def fetch_day(day: date) -> str | None:
    """The file for one day, or None if there is none (holiday/weekend/not yet published)."""
    try:
        return http_get(URL.format(d=day), timeout=60).decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        if e.code == 403:
            raise Blocked("BSE refused the request (403)") from e
        raise


def latest(today: date | None = None, max_back: int = 7, fetch=fetch_day) -> dict[str, Close]:
    """The most recent trading day's closes, looking back at most `max_back` days."""
    day = today or date.today()
    for _ in range(max_back):
        text = fetch(day)
        if text:
            rows = parse_bhavcopy(text)
            if rows:
                return rows
        day -= timedelta(days=1)
    return {}


def store(conn, rows: dict[str, Close]) -> int:
    """Write closes for every equity we track; move holdings forward. Returns stocks updated."""
    updated = 0
    with conn.transaction():
        cur = conn.cursor()
        cur.execute("SELECT isin FROM instruments WHERE kind = 'equity'")
        for (isin,) in cur.fetchall():
            r = rows.get(isin)
            if not r:
                continue
            cur.execute(
                "INSERT INTO nav_history (isin, date, nav) VALUES (%s, %s, %s) "
                "ON CONFLICT (isin, date) DO UPDATE SET nav = EXCLUDED.nav",
                (isin, r.date, r.close),
            )
            cur.execute(
                """
                UPDATE holdings SET price = %s, price_date = %s, value = round(units * %s, 2)
                WHERE isin = %s AND price_date <= %s
                """,
                (r.close, r.date, r.close, isin, r.date),
            )
            updated += 1
    return updated


def backfill(conn, days: int, today: date | None = None, fetch=fetch_day, pause: float = 1.0) -> int:
    """Closes for each of the last `days` calendar days (one request per weekday, politely spaced)."""
    day = today or date.today()
    stored = 0
    for i in range(days):
        d = day - timedelta(days=i)
        if d.weekday() >= 5:
            continue
        text = fetch(d)
        if text:
            stored += store(conn, parse_bhavcopy(text)) > 0
        if pause:
            time.sleep(pause)
    return stored
