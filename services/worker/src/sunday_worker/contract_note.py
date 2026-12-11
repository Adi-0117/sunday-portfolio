"""Broker contract notes -> PII-free trade-log entries (same shape as the Kite trade log).

A broker emails a contract note at the end of every day you trade. Reading it means a
trade shows up the same evening, instead of with next month's depository statement.

Zerodha's "Combined Equity Contract Note" has, after a header full of personal details:
- a summary table, one row per ISIN: buy qty/avg price, sell qty/avg price, net qty;
- "Annexure A", one row per trade: order no, time, trade no, time, SYMBOL-EQ/ISIN, B/S,
  exchange, quantity, brokerage, net rate, net total.
We read only the Annexure rows, the summary rows and the trade date. The trade rows must
add up to the summary per ISIN and side, or the note is refused (a row we failed to read
would otherwise miscount shares). Trade numbers are only kept salted and hashed (the same
key the Kite log uses), so a trade seen in both places counts once. Name, address, PAN,
client code and order numbers never leave this module.

Other brokers (Groww, Upstox, Angel One) need a real sample each before a reader is added.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from .kite import _key


class NotAContractNote(ValueError):
    """Not a contract note we can read (or the password didn't open it)."""


class ContractNoteMismatch(ValueError):
    """The trade rows don't add up to the note's own summary: refuse rather than miscount."""


_NUM = r"[−-]?[\d,]+(?:\.\d+)?"
_ISIN = r"IN[A-Z0-9]{9}\d"
_TRADE = re.compile(
    rf"^[ \t]*(?P<order>\d+)[ \t]+\d{{2}}:\d{{2}}:\d{{2}}[ \t]+(?P<trade>\d+)[ \t]+\d{{2}}:\d{{2}}:\d{{2}}[ \t]+"
    rf"(?P<desc>\S+?)/(?P<isin>{_ISIN})[ \t]+(?P<side>[BS])[ \t]+(?P<exch>NSE|BSE)[ \t]+"
    rf"(?P<qty>\d+)[ \t]+(?P<brok>{_NUM})[ \t]+(?P<rate>{_NUM})[ \t]+(?:{_NUM}[ \t]+)?(?P<total>\(?{_NUM}\)?)(?!\S)",
    re.MULTILINE,
)
_SUMMARY = re.compile(rf"^[ \t]*(?P<isin>{_ISIN})[ \t]+(?P<sym>\S.*?)[ \t]+(?P<nums>(?:{_NUM}[ \t]+){{11}}{_NUM})[ \t]*$", re.MULTILINE)
_DATE = re.compile(r"^\s*Date:\s*(\d{2})/(\d{2})/(\d{4})\s*$", re.MULTILINE)


def _d(s: str) -> Decimal:
    return Decimal(s.replace("−", "-").replace(",", ""))


@dataclass(frozen=True)
class NoteSummary:
    broker: str
    trade_date: date
    trades: int
    stocks: int


def entries_from_text(text: str) -> tuple[NoteSummary, list[dict]]:
    """Trade-log entries from a contract note's text. Raises if it isn't one, or doesn't add up."""
    if "Zerodha Broking Limited" not in text or "CONTRACT NOTE" not in text.upper():
        raise NotAContractNote("not a Zerodha contract note")
    m = _DATE.search(text)
    if not m:
        raise NotAContractNote("no trade date")
    day = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))

    expected: dict[tuple[str, str], Decimal] = {}
    for s in _SUMMARY.finditer(text):
        nums = [_d(x) for x in s.group("nums").split()]
        expected[(s.group("isin"), "buy")] = nums[0]
        expected[(s.group("isin"), "sell")] = nums[5]

    out: list[dict] = []
    seen: dict[tuple[str, str], Decimal] = {}
    for t in _TRADE.finditer(text):
        qty, brok, rate = Decimal(t.group("qty")), _d(t.group("brok")), _d(t.group("rate"))
        kind = "buy" if t.group("side") == "B" else "sell"
        # Net rate includes brokerage; the trade price (what Kite and the tradebook show) doesn't.
        per_share = (brok / qty) if qty else Decimal(0)
        price = (rate - per_share if kind == "buy" else rate + per_share).quantize(Decimal("0.0001"))
        symbol = re.sub(r"-(EQ|BE|BZ|SM|ST)$", "", t.group("desc"))
        isin = t.group("isin")
        seen[(isin, kind)] = seen.get((isin, kind), Decimal(0)) + qty
        out.append({
            "key": _key("trade", f"{t.group('exch')}:{t.group('trade')}"), "asset": "stock", "isin": isin,
            "symbol": symbol, "date": day.isoformat(), "kind": kind, "units": str(qty),
            "price": str(price.normalize()), "amount": str((qty * price).quantize(Decimal("0.01"))),
            "source": "contract_note",
        })

    if not expected:
        raise NotAContractNote("no equity summary table")
    for k, want in expected.items():
        if seen.get(k, Decimal(0)) != want:
            raise ContractNoteMismatch(f"{k[0]} {k[1]}: trades add up to {seen.get(k, 0)}, summary says {want}")
    for k in seen:
        if k not in expected:
            raise ContractNoteMismatch(f"{k[0]} {k[1]}: traded but not in the summary")

    summary = NoteSummary(broker="zerodha", trade_date=day, trades=len(out), stocks=len({e["isin"] for e in out}))
    return summary, out


def read_contract_note(pdf: bytes | io.BytesIO, password: str) -> tuple[NoteSummary, list[dict]]:
    """Open a (usually PAN-locked) contract note PDF in memory and read its trades."""
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(pdf if isinstance(pdf, io.BytesIO) else io.BytesIO(pdf))
        if reader.is_encrypted and not reader.decrypt(password.strip().upper()):
            raise NotAContractNote("the password didn't open it")
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
    except PdfReadError as e:
        raise NotAContractNote("not a readable PDF") from e
    return entries_from_text(text)
