"""Daily fund prices (NAVs) from AMFI's official NAVAll.txt.

The file is ~18k lines of `code;isin_growth;isin_reinvest;scheme;plan;option;nav;date`,
interleaved with header lines naming the category ("Open Ended Schemes(Equity
Scheme - Flexi Cap Fund)") and the fund house ("PPFAS Mutual Fund").
"""

from __future__ import annotations

import re
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

import psycopg

NAV_URL = "https://portal.amfiindia.com/spages/NAVAll.txt"
_CATEGORY = re.compile(r"^[^;]*Schemes\s*\((.+)\)\s*$")


@dataclass(frozen=True)
class NavRow:
    amfi_code: str
    isin: str
    scheme: str
    plan: str
    nav: Decimal
    date: date
    category: str | None
    amc: str | None


def parse_navall(text: str) -> dict[str, NavRow]:
    """Map every ISIN in the file to its row. Both growth and reinvest ISINs are keyed."""
    out: dict[str, NavRow] = {}
    category = amc = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("Scheme Code"):
            continue
        if ";" not in line:
            m = _CATEGORY.match(line)
            if m:
                category, amc = m.group(1).strip(), None
            else:
                amc = line
            continue
        parts = [p.strip() for p in line.split(";")]
        if len(parts) < 8:
            continue
        code, isin1, isin2, scheme, plan, option, nav_s, date_s = parts[:8]
        try:
            nav = Decimal(nav_s)
            d = datetime.strptime(date_s, "%d-%b-%Y").date()
        except (InvalidOperation, ValueError):
            continue  # "N.A." NAVs for wound-up schemes
        plan_label = " · ".join(x for x in (plan, option) if x and x != "-")
        for isin in (isin1, isin2):
            if isin and isin != "-":
                out[isin] = NavRow(code, isin, scheme, plan_label, nav, d, category, amc)
    return out


def fetch_navall() -> str:
    req = urllib.request.Request(NAV_URL, headers={"User-Agent": "sunday-portfolio/0.1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", errors="replace")


def refresh_navs(conn: psycopg.Connection, rows: dict[str, NavRow] | None = None) -> int:
    """Update every held fund to AMFI's latest NAV. Returns how many funds were updated."""
    rows = rows if rows is not None else parse_navall(fetch_navall())
    updated = 0
    with conn.transaction():
        cur = conn.cursor()
        cur.execute("SELECT isin FROM instruments WHERE kind = 'fund'")
        for (isin,) in cur.fetchall():
            r = rows.get(isin)
            if not r:
                continue
            cur.execute(
                """
                UPDATE instruments SET name = %s, plan = %s, category = %s,
                  amc = COALESCE(%s, amc), amfi_code = %s, updated_at = now()
                WHERE isin = %s
                """,
                (r.scheme, r.plan, r.category, r.amc, r.amfi_code, isin),
            )
            cur.execute(
                "INSERT INTO nav_history (isin, date, nav) VALUES (%s, %s, %s) "
                "ON CONFLICT (isin, date) DO UPDATE SET nav = EXCLUDED.nav",
                (isin, r.date, r.nav),
            )
            # Only move prices forward: never overwrite a newer statement price with an older NAV.
            cur.execute(
                """
                UPDATE holdings SET price = %s, price_date = %s, value = round(units * %s, 2)
                WHERE isin = %s AND price_date <= %s
                """,
                (r.nav, r.date, r.nav, isin, r.date),
            )
            updated += 1
    return updated
