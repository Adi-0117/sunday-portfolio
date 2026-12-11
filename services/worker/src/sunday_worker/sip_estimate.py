"""Estimated SIP instalments: keep fund units current between statements.

Groww funds only change units when a new CAMS statement is imported, so a monthly SIP
would be missing until then. This fills the gap with *estimates*, marked as such:

  - A fund has a running SIP when its statement shows SIP instalments in at least two
    different months, the latest within the last 45 days (older: treated as stopped).
  - Each due date after the last confirmed instalment AND after the statement date gets
    an instalment of the last amount, at that day's official NAV (the first NAV on or after
    the due date; none yet means not yet).
  - At most MAX_AHEAD estimates per fund: a stopped or changed SIP can't drift for long.
  - No estimate where a real purchase already sits within CONFIRM_WINDOW days of the due
    date (Coin SIPs, confirmed at each Zerodha refresh, are never counted twice).

Estimates live in `transactions` with `estimated = true` and are added to the holding's
units and cost. Every run first takes the old ones out again, so it's safe to repeat; a
reload (`load --me`, a new statement, a Zerodha refresh) rebuilds from statements and then
runs this again, so confirmed instalments replace estimates on their own.
"""

from __future__ import annotations

import statistics
from calendar import monthrange
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

MIN_MONTHS = 2
ACTIVE_DAYS = 45
MAX_AHEAD = 2
CONFIRM_WINDOW = 10  # days either side of a due date


@dataclass(frozen=True)
class Sip:
    isin: str
    day: int  # usual day of the month
    amount: Decimal  # the latest instalment
    last: date  # latest confirmed instalment


@dataclass(frozen=True)
class Due:
    isin: str
    due: date
    amount: Decimal


def _on_day(year: int, month: int, day: int) -> date:
    while month > 12:
        year, month = year + 1, month - 12
    return date(year, month, min(day, monthrange(year, month)[1]))


def detect(isin: str, instalments: list[tuple[date, Decimal]], today: date) -> Sip | None:
    """A running monthly SIP, from the fund's confirmed SIP instalments (date, amount)."""
    rows = sorted((d, a) for d, a in instalments if a and a > 0)
    if len({(d.year, d.month) for d, _ in rows}) < MIN_MONTHS:
        return None
    last_date, last_amount = rows[-1]
    if (today - last_date).days > ACTIVE_DAYS:
        return None
    # The first instalment is often off-schedule (set-up date); use the recent ones.
    recent = [d.day for d, _ in rows[1:]][-3:] or [last_date.day]
    return Sip(isin, int(statistics.median_low(recent)), last_amount, last_date)


def due_dates(sip: Sip, *, after: date, today: date, confirmed: list[date]) -> list[date]:
    """Due dates for estimated instalments: after both the last instalment and `after`
    (the statement date), up to today, skipping any a real purchase already covers."""
    out, k = [], 1
    while len(out) < MAX_AHEAD:
        due = _on_day(sip.last.year, sip.last.month + k, sip.day)
        k += 1
        if due > today:
            break
        if due <= sip.last or due <= after:
            continue
        if any(abs((c - due).days) <= CONFIRM_WINDOW for c in confirmed):
            continue
        out.append(due)
    return out


def _units(amount: Decimal, nav: Decimal) -> Decimal:
    return (amount / nav).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


def apply_estimates(conn, slug: str = "me", today: date | None = None) -> list[dict]:
    """Recompute this portfolio's estimated instalments. Returns what is now estimated."""
    today = today or date.today()
    with conn.transaction():
        cur = conn.cursor()
        cur.execute("SELECT id FROM portfolios WHERE slug = %s", (slug,))
        row = cur.fetchone()
        if not row:
            return []
        pid = row[0]

        # 1. Take the previous estimates out of the holdings, then drop them.
        cur.execute(
            "SELECT isin, coalesce(sum(units), 0), coalesce(sum(amount), 0) FROM transactions "
            "WHERE portfolio_id = %s AND estimated GROUP BY isin",
            (pid,),
        )
        for isin, units, amount in cur.fetchall():
            cur.execute(
                "UPDATE holdings SET units = units - %s, cost = CASE WHEN cost IS NULL THEN NULL ELSE cost - %s END, "
                "value = round((units - %s) * price, 2) WHERE portfolio_id = %s AND isin = %s",
                (units, amount, units, pid, isin),
            )
        cur.execute("DELETE FROM transactions WHERE portfolio_id = %s AND estimated", (pid,))

        # 2. The statement date funds' transactions come from (CAMS / KFintech).
        cur.execute("SELECT max(as_of) FROM portfolio_imports WHERE source IN ('cams', 'kfintech')")
        statement = (cur.fetchone() or [None])[0] or date.min

        cur.execute(
            "SELECT t.isin, t.date, t.kind, t.amount FROM transactions t "
            "JOIN holdings h ON h.portfolio_id = t.portfolio_id AND h.isin = t.isin "
            "JOIN instruments i ON i.isin = t.isin "
            "WHERE t.portfolio_id = %s AND i.kind = 'fund' AND t.kind IN ('sip', 'buy')",
            (pid,),
        )
        sips: dict[str, list[tuple[date, Decimal]]] = {}
        bought: dict[str, list[date]] = {}
        for isin, d, kind, amount in cur.fetchall():
            bought.setdefault(isin, []).append(d)
            if kind == "sip":
                sips.setdefault(isin, []).append((d, amount))

        added = []
        for isin, rows in sips.items():
            sip = detect(isin, rows, today)
            if not sip:
                continue
            for due in due_dates(sip, after=statement, today=today, confirmed=bought.get(isin, [])):
                cur.execute(
                    "SELECT date, nav FROM nav_history WHERE isin = %s AND date >= %s ORDER BY date LIMIT 1",
                    (isin, due),
                )
                nav_row = cur.fetchone()
                if not nav_row or not nav_row[1]:
                    break  # that day's NAV isn't out yet; later instalments can't be either
                nav_date, nav = nav_row
                units = _units(sip.amount, Decimal(nav))
                cur.execute(
                    "INSERT INTO transactions (portfolio_id, isin, date, kind, amount, units, price, estimated) "
                    "VALUES (%s, %s, %s, 'sip', %s, %s, %s, true)",
                    (pid, isin, nav_date, sip.amount, units, nav),
                )
                cur.execute(
                    "UPDATE holdings SET units = units + %s, cost = CASE WHEN cost IS NULL THEN NULL ELSE cost + %s END, "
                    "value = round((units + %s) * price, 2) WHERE portfolio_id = %s AND isin = %s",
                    (units, sip.amount, units, pid, isin),
                )
                added.append({"isin": isin, "date": nav_date.isoformat(), "amount": float(sip.amount),
                              "units": float(units)})
    return added
