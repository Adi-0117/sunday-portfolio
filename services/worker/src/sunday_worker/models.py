"""The normalized portfolio format.

This is the contract between every importer (CAS PDFs, broker CSVs, the demo
seed) and the rest of the app. It deliberately holds NO personal identifiers:
no name, PAN, email, phone, address, or raw folio/demat numbers. Account
identifiers are reduced to a salted hash so the same account still dedupes
across imports.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from enum import StrEnum

from pydantic import BaseModel, Field


class Source(StrEnum):
    CAMS = "cams"
    KFINTECH = "kfintech"
    CDSL = "cdsl"
    NSDL = "nsdl"
    ZERODHA_TRADEBOOK = "zerodha_tradebook"
    KITE = "kite"  # Zerodha Kite Connect API: holdings snapshot + trades seen at each sync
    DEMAT_STATEMENT = "demat_statement"  # a broker's own monthly demat statement (e.g. Groww)
    DEMO = "demo"


class TxnKind(StrEnum):
    BUY = "buy"  # lump-sum purchase, switch-in, gift-in
    SIP = "sip"  # systematic purchase
    SELL = "sell"  # redemption, switch-out, gift-out
    DIVIDEND_PAYOUT = "dividend_payout"
    DIVIDEND_REINVEST = "dividend_reinvest"
    TAX = "tax"  # stamp duty / STT / TDS: tracked, not cash-flow for XIRR
    OTHER = "other"


class Transaction(BaseModel):
    date: date
    kind: TxnKind
    amount: Decimal | None = None  # rupees; positive = money you put in
    units: Decimal | None = None
    price: Decimal | None = None  # NAV for funds, trade price for stocks


class FundHolding(BaseModel):
    isin: str
    amfi_code: str | None = None
    scheme: str
    amc: str | None = None
    category: str | None = None  # SEBI category, when the source knows it (AMFI fills it later)
    account_ref: str  # salted hash of the folio / demat account, never the raw number
    held_via: Source
    units: Decimal
    nav: Decimal
    value: Decimal
    cost: Decimal | None = None
    price_date: date | None = None  # date of `nav`; filled by merge() from the source statement
    transactions: list[Transaction] = Field(default_factory=list)


class EquityHolding(BaseModel):
    isin: str
    symbol: str | None = None
    exchange: str | None = None
    name: str | None = None
    account_ref: str
    held_via: Source
    quantity: Decimal
    price: Decimal
    value: Decimal
    price_date: date | None = None
    cost: Decimal | None = None  # quantity x broker's average buy price, when trades are incomplete
    transactions: list[Transaction] = Field(default_factory=list)


class Portfolio(BaseModel):
    as_of: date
    sources: list[Source]
    funds: list[FundHolding] = Field(default_factory=list)
    equities: list[EquityHolding] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)

    @property
    def total_value(self) -> Decimal:
        return sum((h.value for h in self.funds), Decimal(0)) + sum(
            (h.value for h in self.equities), Decimal(0)
        )
