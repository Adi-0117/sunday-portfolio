"""Turn a CAS PDF (CAMS / KFintech / CDSL / NSDL) into a normalized Portfolio.

Which statement covers what, for a Groww + Zerodha investor:
  * CAMS/KFintech *detailed* CAS -> MF folios held directly with the fund house
    (Groww). This one includes the full transaction history, which XIRR needs.
  * CDSL (or NSDL) CAS -> everything in the demat account: Kite stocks AND Coin
    mutual funds (Coin keeps fund units in demat). Holdings only, no transaction
    history; that comes from the Zerodha Console tradebook (separate importer).

Personal data is dropped here, at the boundary: nothing downstream ever sees
the investor's name, PAN, email, mobile, address or raw account numbers.
"""

from __future__ import annotations

import hashlib
import os
from datetime import date
from decimal import Decimal
from pathlib import Path

from dateutil import parser as dateparser

from .models import EquityHolding, FundHolding, Portfolio, Source, Transaction, TxnKind

_TXN_MAP: dict[str, TxnKind] = {
    "PURCHASE": TxnKind.BUY,
    "PURCHASE_SIP": TxnKind.SIP,
    "SWITCH_IN": TxnKind.BUY,
    "SWITCH_IN_MERGER": TxnKind.BUY,
    "GIFT_IN": TxnKind.BUY,
    "REDEMPTION": TxnKind.SELL,
    "SWITCH_OUT": TxnKind.SELL,
    "SWITCH_OUT_MERGER": TxnKind.SELL,
    "GIFT_OUT": TxnKind.SELL,
    "DIVIDEND_PAYOUT": TxnKind.DIVIDEND_PAYOUT,
    "DIVIDEND_REINVEST": TxnKind.DIVIDEND_REINVEST,
    "STT_TAX": TxnKind.TAX,
    "STAMP_DUTY_TAX": TxnKind.TAX,
    "TDS_TAX": TxnKind.TAX,
}


def account_ref(raw: str | None) -> str:
    """Salted, truncated hash of a folio / demat id so it dedupes but can't be read back."""
    salt = os.environ.get("SUNDAY_ACCOUNT_SALT", "dev-only-salt-change-me")
    return hashlib.sha256(f"{salt}:{raw or 'unknown'}".encode()).hexdigest()[:12]


def _to_date(v: date | str) -> date:
    return v if isinstance(v, date) else dateparser.parse(v, dayfirst=True).date()


def _dec(v) -> Decimal | None:
    return None if v is None else Decimal(str(v))


def normalize(cas) -> Portfolio:
    """Convert casparser's output (CASData or NSDLCASData) to a Portfolio."""
    file_type = str(getattr(cas.file_type, "value", cas.file_type)).upper()
    as_of = _to_date(cas.statement_period.to)
    warnings = list(getattr(cas, "parse_warnings", []) or [])

    if file_type in ("CAMS", "KFINTECH"):
        source = Source.CAMS if file_type == "CAMS" else Source.KFINTECH
        cas_type = str(getattr(cas.cas_type, "value", cas.cas_type)).upper()
        if cas_type == "SUMMARY":
            warnings.append(
                "This is a SUMMARY CAS: holdings and cost only, no transaction history, so "
                "XIRR can't be computed. Request the DETAILED CAS from CAMS for full history."
            )
        funds: list[FundHolding] = []
        for folio in cas.folios:
            for s in folio.schemes:
                if not s.isin:
                    warnings.append(f"Skipped scheme without ISIN: {s.scheme}")
                    continue
                if Decimal(s.close) == 0 and not s.transactions:
                    continue  # closed and empty
                txns = [
                    Transaction(
                        date=_to_date(t.date),
                        kind=_TXN_MAP.get(str(getattr(t.type, "value", t.type)), TxnKind.OTHER),
                        amount=_dec(t.amount),
                        units=_dec(t.units),
                        price=_dec(t.nav),
                    )
                    for t in s.transactions
                ]
                funds.append(
                    FundHolding(
                        isin=s.isin,
                        amfi_code=s.amfi,
                        scheme=s.scheme,
                        amc=folio.amc,
                        account_ref=account_ref(folio.folio),
                        held_via=source,
                        units=Decimal(s.close),
                        nav=Decimal(s.valuation.nav),
                        value=Decimal(s.valuation.value),
                        cost=_dec(s.valuation.cost),
                        transactions=txns,
                    )
                )
        return Portfolio(as_of=as_of, sources=[source], funds=funds, warnings=warnings)

    if file_type in ("CDSL", "NSDL"):
        source = Source.CDSL if file_type == "CDSL" else Source.NSDL
        funds, equities = [], []
        for acct in cas.accounts:
            ref = account_ref(f"{acct.dp_id}{acct.client_id}" or acct.name)
            for e in acct.equities:
                equities.append(
                    EquityHolding(
                        isin=e.isin,
                        symbol=e.symbol,
                        exchange=e.exchange,
                        name=e.name,
                        account_ref=ref,
                        held_via=source,
                        quantity=Decimal(e.num_shares),
                        price=Decimal(e.price),
                        value=Decimal(e.value),
                    )
                )
            for m in acct.mutual_funds:
                funds.append(
                    FundHolding(
                        isin=m.isin,
                        amfi_code=m.amfi,
                        scheme=m.name or m.isin,
                        account_ref=ref,
                        held_via=source,
                        units=Decimal(m.balance),
                        nav=Decimal(m.nav),
                        value=Decimal(m.value),
                        cost=_dec(m.total_cost),
                    )
                )
        return Portfolio(
            as_of=as_of, sources=[source], funds=funds, equities=equities, warnings=warnings
        )

    raise ValueError(f"Unsupported CAS file type: {file_type}")


def import_cas(pdf: Path, password: str) -> Portfolio:
    return import_cas_file(str(pdf), password)


def import_cas_file(pdf, password: str) -> Portfolio:
    """A path or an open file (an upload kept in memory, never written to disk)."""
    import casparser  # imported lazily so tests of normalize() don't need a PDF backend

    return normalize(casparser.read_cas_pdf(pdf, password))
