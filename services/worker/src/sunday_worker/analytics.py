"""Portfolio-level calculations built on the normalized model."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from .models import FundHolding, Portfolio, TxnKind
from .xirr import xirr

_OUTFLOW = {TxnKind.BUY, TxnKind.SIP}
_INFLOW = {TxnKind.SELL, TxnKind.DIVIDEND_PAYOUT}


def holding_cashflows(h: FundHolding, as_of: date) -> list[tuple[date, float]]:
    flows: list[tuple[date, float]] = []
    for t in h.transactions:
        if t.amount is None:
            continue
        amt = abs(float(t.amount))
        if t.kind in _OUTFLOW:
            flows.append((t.date, -amt))
        elif t.kind in _INFLOW:
            flows.append((t.date, amt))
    if flows and h.value:
        flows.append((as_of, float(h.value)))
    return flows


def holding_xirr(h: FundHolding, as_of: date) -> float | None:
    return xirr(holding_cashflows(h, as_of))


def portfolio_xirr(p: Portfolio) -> float | None:
    """XIRR across every fund that has transaction history."""
    flows: list[tuple[date, float]] = []
    for h in p.funds:
        flows.extend(holding_cashflows(h, p.as_of))
    return xirr(flows)


# Under a year, an annualised rate exaggerates: +6% over 5 months reads as "~15%
# a year". Funds and SEBI-style factsheets show plain (absolute) returns below a
# year, and so do we.
MIN_DAYS_TO_ANNUALISE = 365


@dataclass(frozen=True)
class Return:
    value: float
    annualised: bool  # True: XIRR (per year). False: absolute gain since first investment.

    def label(self) -> str:
        return f"{self.value * 100:+.2f}%" + (" /yr" if self.annualised else " abs")


def returns_from_flows(flows: list[tuple[date, float]], as_of: date) -> Return | None:
    out = -sum(a for _, a in flows if a < 0)
    if not flows or out <= 0:
        return None
    first = min(d for d, _ in flows)
    if (as_of - first).days >= MIN_DAYS_TO_ANNUALISE:
        r = xirr(flows)
        return None if r is None else Return(r, annualised=True)
    back = sum(a for _, a in flows if a > 0)
    return Return(back / out - 1, annualised=False)


def holding_return(h: FundHolding, as_of: date) -> Return | None:
    return returns_from_flows(holding_cashflows(h, as_of), as_of)


def portfolio_return(p: Portfolio) -> Return | None:
    flows: list[tuple[date, float]] = []
    for h in p.funds:
        flows.extend(holding_cashflows(h, p.as_of))
    return returns_from_flows(flows, p.as_of)


def invested(h: FundHolding) -> Decimal:
    """Net cash you put in. Prefers transactions over the statement's "cost", which for
    dividend-reinvest plans also counts the reinvested dividends as if you paid them."""
    if not h.transactions and h.cost is not None:
        return h.cost
    total = Decimal(0)
    for t in h.transactions:
        if t.amount is None:
            continue
        if t.kind in _OUTFLOW:
            total += abs(t.amount)
        elif t.kind == TxnKind.SELL:
            total -= abs(t.amount)
    return total
