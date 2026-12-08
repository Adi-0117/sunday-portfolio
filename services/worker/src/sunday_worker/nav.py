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
    plan: str  # display label, e.g. "Direct Plan · Growth"
    nav: Decimal
    date: date
    category: str | None
    amc: str | None
    plan_raw: str = ""  # "Direct Plan" / "Regular Plan"
    option_raw: str = ""  # "Growth" / "IDCW Daily" ...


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
                out[isin] = NavRow(code, isin, scheme, plan_label, nav, d, category, amc,
                                   plan, option)
    return out


def _is_growth(option: str) -> bool:
    o = option.lower()
    return "growth" in o and not any(k in o for k in ("idcw", "dividend", "bonus"))


def find_twin(rows: dict[str, NavRow], scheme: str, plan: str) -> NavRow | None:
    """The Growth-option ISIN of `scheme` in `plan` ("direct" or "regular"), if AMFI lists one."""
    cands = [r for r in rows.values()
             if r.scheme == scheme and plan in r.plan_raw.lower() and _is_growth(r.option_raw)]
    return max(cands, key=lambda r: r.date, default=None)  # newest = still-active plan


# Yardsticks for what-ifs, resolved by name so no ISIN is hard-coded.
BENCHMARKS = {"nifty50": ("UTI Nifty 50 Index Fund", "Nifty 50 index fund")}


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
            plan = "direct" if "direct" in r.plan_raw.lower() else "regular"
            growth = r if _is_growth(r.option_raw) else find_twin(rows, r.scheme, plan)
            direct = find_twin(rows, r.scheme, "direct")
            cur.execute(
                "UPDATE instruments SET growth_isin = %s, direct_growth_isin = %s WHERE isin = %s",
                (growth.isin if growth else None, direct.isin if direct else None, isin),
            )
            updated += 1

        for key, (scheme, label) in BENCHMARKS.items():
            b = find_twin(rows, scheme, "direct")
            if b:
                cur.execute(
                    "INSERT INTO benchmarks (scope, key, isin, label) VALUES ('real', %s, %s, %s) "
                    "ON CONFLICT (scope, key) DO UPDATE SET isin = EXCLUDED.isin, label = EXCLUDED.label",
                    (key, b.isin, label),
                )
    return updated


# ---------------------------------------------------------------- history

HISTORY_URL = "https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx?frmdt={}&todt={}"


def parse_history(text: str, wanted: set[str]) -> list[tuple[str, date, Decimal]]:
    """AMFI history rows: code;name;plan;option;isin_growth;isin_reinvest;nav;date."""
    out = []
    for line in text.splitlines():
        parts = [p.strip() for p in line.split(";")]
        if len(parts) < 8 or not parts[0].isdigit():
            continue
        isins = {x for x in parts[4:6] if x and x != "-"} & wanted
        if not isins:
            continue
        try:
            nav = Decimal(parts[6])
            d = datetime.strptime(parts[7], "%d-%b-%Y").date()
        except (InvalidOperation, ValueError):
            continue
        out.extend((isin, d, nav) for isin in isins)
    return out


def fetch_history(conn: psycopg.Connection, isins: set[str], start: date, end: date) -> int:
    """Download every fund's NAVs for [start, end] month by month and keep only `isins`.

    AMFI's history report covers all schemes, so we never tell anyone which funds we hold.
    """
    from datetime import timedelta

    stored = 0
    cur_start = start
    while cur_start <= end:
        cur_end = min(cur_start + timedelta(days=30), end)
        url = HISTORY_URL.format(cur_start.strftime("%d-%b-%Y"), cur_end.strftime("%d-%b-%Y"))
        req = urllib.request.Request(url, headers={"User-Agent": "sunday-portfolio/0.1"})
        with urllib.request.urlopen(req, timeout=300) as r:
            rows = parse_history(r.read().decode("utf-8", errors="replace"), isins)
        with conn.transaction():
            conn.cursor().executemany(
                "INSERT INTO nav_history (isin, date, nav) VALUES (%s, %s, %s) "
                "ON CONFLICT (isin, date) DO UPDATE SET nav = EXCLUDED.nav",
                rows,
            )
        stored += len(rows)
        print(f"  {cur_start} → {cur_end}: {len(rows)} prices")
        cur_start = cur_end + timedelta(days=1)
    return stored
