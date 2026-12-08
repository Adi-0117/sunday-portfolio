"""Combine several imported statements into one portfolio.

The same fund can appear in more than one statement: Coin funds are in both
the CAMS CAS (with transaction history) and the CDSL CAS (holdings only). We
keep one holding per ISIN, preferring:
  1. the copy that has transaction history (needed for returns), then
  2. the most recent statement (fresher units and price).
"""

from __future__ import annotations

from .models import EquityHolding, FundHolding, Portfolio


def merge(portfolios: list[Portfolio]) -> Portfolio:
    if not portfolios:
        raise ValueError("nothing to merge")

    funds: dict[str, tuple[tuple, FundHolding]] = {}
    equities: dict[str, tuple[tuple, EquityHolding]] = {}
    warnings: list[str] = []

    for p in portfolios:
        warnings.extend(p.warnings)
        for h in p.funds:
            h = h.model_copy(update={"price_date": h.price_date or p.as_of})
            rank = (bool(h.transactions), p.as_of)
            if h.isin not in funds or rank > funds[h.isin][0]:
                funds[h.isin] = (rank, h)
        for e in p.equities:
            e = e.model_copy(update={"price_date": e.price_date or p.as_of})
            rank = (bool(e.transactions), p.as_of)
            if e.isin not in equities or rank > equities[e.isin][0]:
                equities[e.isin] = (rank, e)

    return Portfolio(
        as_of=max(p.as_of for p in portfolios),
        sources=sorted({s for p in portfolios for s in p.sources}),
        funds=[h for _, h in funds.values()],
        equities=[e for _, e in equities.values()],
        warnings=warnings,
    )
