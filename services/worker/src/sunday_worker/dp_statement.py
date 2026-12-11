"""A broker's own demat account statement ("Transaction and Holding Statement") -> holdings.

Brokers that are also your depository participant (Groww, for one) email a monthly statement
of the demat account they run for you, locked with your PAN. Unlike the depository's own
CAS, which comes monthly only when the account had activity (otherwise half-yearly), it
arrives every month, so it keeps holdings current in between.

Layout (seen on Groww's; it's the common CDSL back-office format, so other brokers' may
match too): a header with personal details; "STATEMENT OF TRANSACTION", per security
"ISIN: … Scrip Name: …" with opening balance, credits/debits and closing balance;
then "HOLDINGS BALANCE / As on DD-MM-YYYY", one row per security:
ISIN, short name, current balance, free, pledged, … , lock-in, rate, value, and "Total".

We read only the holdings rows and the date. Checks before anything is kept: each row's
quantity x rate must match its value, the values must add up to the statement's Total, and
every closing balance in the transaction section must match the holding. The header (name,
address, PAN, demat id) is never read into anything.
"""

from __future__ import annotations

import io
import re
from datetime import date
from decimal import Decimal

from .cas_import import account_ref
from .models import EquityHolding, FundHolding, Portfolio, Source

_ISIN = re.compile(r"IN[A-Z0-9]{9}\d")
_NUM = re.compile(r"-?[\d,]+(?:\.\d+)?")
_ASON = re.compile(r"HOLDINGS BALANCE\s+As on\s+(\d{2})-(\d{2})-(\d{4})")
_CLOSING = re.compile(r"ISIN:\s*(IN[A-Z0-9]{9}\d).*?Closing Balance\s+([\d,]+(?:\.\d+)?)", re.DOTALL)
HOLDING_NUMBERS = 10  # current, free, pledged, demat, safekeep, remat, earmark, lock-in, rate, value


class NotADematStatement(ValueError):
    """Not a demat account statement we can read (or the password didn't open it)."""


class DematStatementMismatch(ValueError):
    """The rows don't add up to the statement's own totals: refuse rather than guess."""


def _d(s: str) -> Decimal:
    return Decimal(s.replace(",", ""))


def _rows(section: str) -> list[tuple[str, str, list[Decimal]]]:
    """(isin, short name, numbers) for each holdings row; ISINs may be broken across lines."""
    toks = section.split()
    out, i = [], 0
    while i < len(toks):
        t = toks[i]
        isin, step = None, 1
        if _ISIN.fullmatch(t):
            isin = t
        elif len(t) < 12 and i + 1 < len(toks) and _ISIN.fullmatch(t + toks[i + 1]):
            isin, step = t + toks[i + 1], 2
        if isin is None:
            i += 1
            continue
        j, name = i + step, []
        while j < len(toks) and not all(_NUM.fullmatch(x) for x in toks[j:j + HOLDING_NUMBERS]):
            name.append(toks[j])
            j += 1
        nums = toks[j:j + HOLDING_NUMBERS]
        if len(nums) < HOLDING_NUMBERS:
            raise DematStatementMismatch(f"{isin}: row cut short")
        out.append((isin, " ".join(name), [_d(x) for x in nums]))
        i = j + HOLDING_NUMBERS
    return out


def portfolio_from_text(text: str, broker: str = "demat") -> Portfolio:
    if "STATEMENT OF TRANSACTION" not in text or "HOLDINGS BALANCE" not in text:
        raise NotADematStatement("not a demat account statement")
    m = _ASON.search(text)
    if not m:
        raise NotADematStatement("no holdings date")
    as_of = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))

    holdings = text[m.end():]
    total_m = re.search(r"\bTotal\s+([\d,]+\.\d+)", holdings)
    if not total_m:
        raise NotADematStatement("no holdings total")
    rows = _rows(holdings[:total_m.start()])
    if not rows:
        raise NotADematStatement("no holdings rows")

    total = Decimal(0)
    qty_of: dict[str, Decimal] = {}
    funds, equities = [], []
    ref = account_ref(f"{broker}-demat")
    for isin, name, nums in rows:
        qty, rate, value = nums[0], nums[-2], nums[-1]
        if abs(qty * rate - value) > Decimal("0.05") + value * Decimal("0.0001"):
            raise DematStatementMismatch(f"{isin}: {qty} x {rate} is not {value}")
        total += value
        qty_of[isin] = qty
        if qty <= 0:
            continue
        if isin.startswith("INF"):
            funds.append(FundHolding(isin=isin, scheme=name or isin, account_ref=ref, held_via=Source.DEMAT_STATEMENT,
                                     units=qty, nav=rate, value=value, price_date=as_of))
        else:
            equities.append(EquityHolding(isin=isin, name=name or isin, account_ref=ref,
                                          held_via=Source.DEMAT_STATEMENT, quantity=qty, price=rate, value=value,
                                          price_date=as_of))
    if abs(total - _d(total_m.group(1))) > Decimal("0.05"):
        raise DematStatementMismatch(f"rows add up to {total}, statement total is {total_m.group(1)}")
    for c in _CLOSING.finditer(text[:m.start()]):
        if c.group(1) in qty_of and qty_of[c.group(1)] != _d(c.group(2)):
            raise DematStatementMismatch(f"{c.group(1)}: closing balance {c.group(2)} but holding {qty_of[c.group(1)]}")
    return Portfolio(as_of=as_of, sources=[Source.DEMAT_STATEMENT], funds=funds, equities=equities)


def read_demat_statement(pdf: bytes | io.BytesIO, password: str, broker: str = "demat") -> Portfolio:
    """Open a (usually PAN-locked) demat statement PDF in memory and read its holdings."""
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(pdf if isinstance(pdf, io.BytesIO) else io.BytesIO(pdf))
        if reader.is_encrypted and not reader.decrypt(password.strip().upper()):
            raise NotADematStatement("the password didn't open it")
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
    except PdfReadError as e:
        raise NotADematStatement("not a readable PDF") from e
    return portfolio_from_text(text, broker)
