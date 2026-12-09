"""Combine several imported statements into one portfolio.

The same fund can appear in more than one statement: Coin funds are in both
the CAMS CAS (with transaction history) and the CDSL CAS (holdings only). We
keep one holding per ISIN, preferring:
  1. the copy that has transaction history (needed for returns), then
  2. the most recent statement (fresher units and price).
Stocks: the Zerodha tradebook lends its buy/sell history to the statement copy when the
trades up to the statement's date add up to the shares it shows. Trades after that date
then roll the holding forward (sold, topped up, or newly bought), since the demat
statement is monthly and the tradebook is usually newer.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from .models import EquityHolding, FundHolding, Portfolio, Source, Transaction, TxnKind


def merge(portfolios: list[Portfolio]) -> Portfolio:
    if not portfolios:
        raise ValueError("nothing to merge")

    funds: dict[str, tuple[tuple, FundHolding]] = {}
    equities: dict[str, tuple[tuple, EquityHolding]] = {}
    warnings: list[str] = []

    history: dict[str, EquityHolding] = {}  # stock trades from the Zerodha tradebook
    for p in portfolios:
        warnings.extend(p.warnings)
        if Source.ZERODHA_TRADEBOOK in p.sources:
            for e in p.equities:
                history[e.isin] = e
            continue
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

    stocks: list[EquityHolding] = []
    for _, e in equities.values():
        e = attach_trades(e, history.get(e.isin), warnings)
        if e.quantity > 0:
            stocks.append(e)
    # Bought after the newest statement, so no statement has them yet.
    stmt_dates = [p.as_of for p in portfolios if p.equities and Source.ZERODHA_TRADEBOOK not in p.sources]
    cut = max(stmt_dates, default=date.min)
    for isin, t in history.items():
        if isin in equities:
            continue
        if _net(t.transactions, cut) == 0 and t.quantity > 0:
            stocks.append(t)
            warnings.append(f"note: {t.symbol or isin} bought after the last statement ({cut}); added from the tradebook")
        elif t.quantity > 0:
            warnings.append(f"{t.symbol or isin}: in the tradebook ({t.quantity} shares) but not in any statement")

    return Portfolio(
        # A tradebook's last trade date isn't a valuation date: statements set as_of.
        as_of=max((p.as_of for p in portfolios if Source.ZERODHA_TRADEBOOK not in p.sources),
                  default=max(p.as_of for p in portfolios)),
        sources=sorted({s for p in portfolios for s in p.sources}),
        funds=[h for _, h in funds.values()],
        equities=stocks,
        warnings=warnings,
    )


def _settled(d: date) -> date:
    """T+1: shares reach the demat account the next weekday (exchange holidays ignored)."""
    d += timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def _net(txns: list[Transaction], cut: date, settled: bool = False) -> Decimal:
    """Shares held at the statement date `cut`, from trades alone."""
    def counts(t: Transaction) -> bool:
        return _settled(t.date) <= cut if settled else t.date < cut
    return sum(((t.units or 0) * (1 if t.kind == TxnKind.BUY else -1) for t in txns if counts(t)), Decimal(0))


def attach_trades(e: EquityHolding, t: EquityHolding | None, warnings: list[str]) -> EquityHolding:
    """Tradebook history onto the statement holding, then roll it forward to the last trade.

    Only when the trades up to the statement's date add up to the shares it shows; otherwise
    the return would be wrong (bonus, split, transfer-in, or trades outside the downloaded
    dates), so we say so and leave the stock as the statement has it."""
    if t is None or e.transactions:
        return e
    cut = e.price_date
    if cut is None:
        return e
    if e.quantity not in (_net(t.transactions, cut), _net(t.transactions, cut, settled=True)):
        warnings.append(
            f"{e.symbol or t.symbol or e.isin}: trades up to {cut} add up to {_net(t.transactions, cut)} shares "
            f"but the statement shows {e.quantity}; purchase history not used (bonus, split, transfer, or "
            "trades outside the downloaded dates)"
        )
        return e
    qty = t.quantity  # all trades: the holding as of the last trade
    if qty != e.quantity:
        warnings.append(f"note: {e.symbol or t.symbol or e.isin} traded since the statement ({cut}): "
                        f"{'sold out' if qty == 0 else f'now {qty} shares'}")
    return e.model_copy(update={"transactions": t.transactions, "quantity": qty,
                                "value": (qty * e.price).quantize(Decimal("0.01"))})
