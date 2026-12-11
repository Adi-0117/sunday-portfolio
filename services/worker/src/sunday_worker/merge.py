"""Combine imported statements, the Zerodha tradebook and the Kite trade log into one portfolio.

Funds: the same fund can be in several statements (Coin funds are in the CAMS CAS with
history, the CDSL CAS without, and the Kite snapshot without). We keep the copy with
transaction history, then roll it forward to a newer snapshot using the fund orders seen
since, but only when those orders explain the change in units exactly.

Stocks: holdings come from the newest full demat view (Kite snapshot or CDSL/NSDL CAS);
buy/sell history comes from the tradebook and the Kite trade log. History is attached only
when the trades up to the statement's date add up to the shares it shows (otherwise the
return would be wrong: bonus, split, transfer, or missing dates). Later trades roll the
holding forward (sold, topped up, newly bought). Without usable history a stock keeps the
broker's average-price cost, so "invested" is still right; only the dated return is lost.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
from decimal import Decimal

from .models import EquityHolding, FundHolding, Portfolio, Source, Transaction, TxnKind

FULL_DEMAT_VIEW = {Source.KITE, Source.CDSL, Source.NSDL}
_BUYS = {TxnKind.BUY, TxnKind.SIP, TxnKind.DIVIDEND_REINVEST}


def union(*lists: list[Transaction]) -> list[Transaction]:
    """Multiset union: the same trade from two sources counts once; two identical fills on one
    day in one source still count twice."""
    best: Counter = Counter()
    first: dict[tuple, Transaction] = {}
    for txns in lists:
        c = Counter()
        for t in txns:
            k = (t.date, t.kind, t.units, t.price)
            c[k] += 1
            first.setdefault(k, t)
        best |= c
    return sorted((first[k] for k, n in best.items() for _ in range(n)), key=lambda t: t.date)


def _sign(t: Transaction) -> int:
    return 1 if t.kind in _BUYS else -1 if t.kind == TxnKind.SELL else 0


def _settled(d: date) -> date:
    """T+1: shares reach the demat account the next weekday (exchange holidays ignored)."""
    d += timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


_RULES = {
    "settled": lambda t, cut: _settled(t.date) <= cut,  # CAS: settled shares on that date
    "before": lambda t, cut: t.date < cut,               # Kite holdings: everything up to yesterday
    "through": lambda t, cut: t.date <= cut,
}


def _net(txns: list[Transaction], counts) -> Decimal:
    return sum(((t.units or 0) * _sign(t) for t in txns if counts(t)), Decimal(0))


def attach_trades(e: EquityHolding, txns: list[Transaction], warnings: list[str]) -> EquityHolding:
    """History onto the statement holding, then roll it forward to the last trade."""
    if not txns or e.transactions or e.price_date is None:
        return e
    cut = e.price_date
    for rule in _RULES.values():
        if _net(txns, lambda t, r=rule: r(t, cut)) == e.quantity:
            later = [t for t in txns if not rule(t, cut)]
            break
    else:
        # No full history (e.g. only recent contract notes): keep the statement's shares and
        # cost, and still roll forward with the trades it can't include yet.
        rule = _RULES["before"] if e.held_via == Source.KITE else _RULES["settled"]
        later = [t for t in txns if not rule(t, cut)]
        if not later:
            before = _net(txns, lambda t: t.date < cut)
            warnings.append(
                f"{e.symbol or e.isin}: trades up to {cut} add up to {before} shares but the holding shows "
                f"{e.quantity}; using the broker's average price instead of trade history (bonus, split, "
                "transfer, or trades on days not synced)"
            )
            return e
        return _roll_forward(e, later, warnings)
    qty = e.quantity + _net(later, lambda t: True)
    if qty != e.quantity:
        warnings.append(f"note: {e.symbol or e.isin} traded since {cut}: "
                        f"{'sold out' if qty == 0 else f'now {qty} shares'}")
    return e.model_copy(update={"transactions": txns, "quantity": qty, "cost": None,
                                "value": (qty * e.price).quantize(Decimal("0.01"))})


def _roll_forward(e: EquityHolding, later: list[Transaction], warnings: list[str]) -> EquityHolding:
    """Statement holding + trades since, without history: average-cost bookkeeping."""
    qty, cost = e.quantity, e.cost
    for t in sorted(later, key=lambda t: t.date):
        units = t.units or Decimal(0)
        if _sign(t) > 0:
            cost = None if cost is None else cost + (t.amount or units * (t.price or 0))
            qty += units
        elif _sign(t) < 0:
            if cost is not None and qty > 0:
                cost = cost * (qty - units) / qty
            qty -= units
    qty = max(qty, Decimal(0))
    warnings.append(f"note: {e.symbol or e.isin} traded since {e.price_date}: "
                    f"{'sold out' if qty == 0 else f'now {qty} shares'}")
    return e.model_copy(update={
        "quantity": qty, "cost": None if cost is None else cost.quantize(Decimal("0.01")),
        "value": (qty * e.price).quantize(Decimal("0.01")),
    })


def roll_fund(h: FundHolding, snap: FundHolding | None, orders: list[Transaction],
              warnings: list[str]) -> FundHolding:
    """Statement copy with history -> newer snapshot, if the orders seen since explain the units."""
    if snap is None or h.price_date is None or snap.price_date is None or snap.price_date <= h.price_date:
        return h
    last_known = max((t.date for t in h.transactions), default=h.price_date)
    new = [t for t in orders if t.date > last_known]
    units = h.units + _net(new, lambda t: True)
    if abs(units - snap.units) > Decimal("0.01") and snap.held_via != Source.KITE:
        # A newer statement (depository or broker) shows different units, e.g. SIPs since the
        # CAMS statement. Trust it for what's held now; the history no longer explains it.
        warnings.append(
            f"{h.scheme}: a newer statement ({snap.price_date}) shows {snap.units} units; the return for this "
            "fund needs a fresh CAMS statement"
        )
        return snap.model_copy(update={"scheme": h.scheme, "amfi_code": h.amfi_code, "amc": h.amc,
                                       "category": h.category})
    if abs(units - snap.units) > Decimal("0.01"):
        warnings.append(
            f"{h.scheme}: Zerodha shows {snap.units} units; the statement ({h.price_date}) plus fund orders "
            f"seen since give {units}. Keeping the statement until they match (refresh within a week of each "
            "SIP so its order is seen)."
        )
        return h
    if not new:
        return h.model_copy(update={"nav": snap.nav, "value": (h.units * snap.nav).quantize(Decimal("0.01")), "price_date": snap.price_date})
    return h.model_copy(update={
        "units": snap.units, "nav": snap.nav, "value": (snap.units * snap.nav).quantize(Decimal("0.01")),
        "price_date": snap.price_date, "transactions": sorted([*h.transactions, *new], key=lambda t: t.date),
    })


def merge(portfolios: list[Portfolio], stock_log: dict[str, list[Transaction]] | None = None,
          fund_log: dict[str, list[Transaction]] | None = None,
          log_symbols: dict[str, str] | None = None) -> Portfolio:
    if not portfolios:
        raise ValueError("nothing to merge")
    stock_log, fund_log = stock_log or {}, fund_log or {}

    funds: dict[str, tuple[tuple, FundHolding]] = {}
    snapshots: dict[str, FundHolding] = {}  # newest history-less copy of each fund
    equities: dict[str, tuple[date, EquityHolding]] = {}
    tradebook: dict[str, list[Transaction]] = {}
    symbols: dict[str, str] = {}  # statements and the tradebook first; the trade log fills gaps
    warnings: list[str] = []
    newest_view: tuple[date, set[str]] | None = None

    for p in portfolios:
        warnings.extend(p.warnings)
        if Source.ZERODHA_TRADEBOOK in p.sources:
            for e in p.equities:
                tradebook[e.isin] = union(tradebook.get(e.isin, []), e.transactions)
                symbols[e.isin] = e.symbol or e.isin
            continue
        for h in p.funds:
            h = h.model_copy(update={"price_date": h.price_date or p.as_of})
            rank = (bool(h.transactions), h.price_date)
            if h.isin not in funds or rank > funds[h.isin][0]:
                funds[h.isin] = (rank, h)
            if not h.transactions and (h.isin not in snapshots or h.price_date > snapshots[h.isin].price_date):
                snapshots[h.isin] = h
        for e in p.equities:
            e = e.model_copy(update={"price_date": e.price_date or p.as_of})
            symbols.setdefault(e.isin, e.symbol or e.isin)
            if e.isin not in equities or (bool(e.transactions), p.as_of) > (bool(equities[e.isin][1].transactions),
                                                                            equities[e.isin][0]):
                equities[e.isin] = (p.as_of, e)
        if set(p.sources) & FULL_DEMAT_VIEW and (newest_view is None or p.as_of > newest_view[0]):
            newest_view = (p.as_of, {e.isin for e in p.equities})

    for isin, sym in (log_symbols or {}).items():
        symbols.setdefault(isin, sym)
    history = {isin: union(tradebook.get(isin, []), stock_log.get(isin, []))
               for isin in tradebook.keys() | stock_log.keys()}

    stocks: list[EquityHolding] = []
    for isin, (as_of, e) in equities.items():
        if newest_view and as_of < newest_view[0] and isin not in newest_view[1] and not history.get(isin):
            warnings.append(f"note: {e.symbol or isin} is not in the newer holdings of {newest_view[0]}; treated as sold")
            continue
        e = attach_trades(e, history.get(isin, []), warnings)
        if e.quantity > 0:
            stocks.append(e)
    cut = newest_view[0] if newest_view else date.min
    for isin, txns in history.items():
        if isin in equities:
            continue
        before = _net(txns, lambda t: t.date < cut)
        total = _net(txns, lambda t: True)
        if before == 0 and total > 0:
            last = txns[-1].price or Decimal(0)
            stocks.append(EquityHolding(
                isin=isin, symbol=symbols.get(isin), name=symbols.get(isin), account_ref="trades",
                held_via=Source.KITE if isin in stock_log else Source.ZERODHA_TRADEBOOK, quantity=total,
                price=last, value=(total * last).quantize(Decimal("0.01")), price_date=txns[-1].date,
                transactions=txns,
            ))
            warnings.append(f"note: {symbols.get(isin, isin)} bought after the last holdings statement ({cut}); "
                            "added from the trades")
        elif total > 0:
            warnings.append(f"{symbols.get(isin, isin)}: {total} shares in the trades but not in any statement")

    out_funds = [roll_fund(h, snapshots.get(isin) if h.transactions else None, fund_log.get(isin, []), warnings)
                 for isin, (_, h) in funds.items()]
    return Portfolio(
        # A tradebook's last trade date isn't a valuation date: statements set as_of.
        as_of=max((p.as_of for p in portfolios if Source.ZERODHA_TRADEBOOK not in p.sources),
                  default=max(p.as_of for p in portfolios)),
        sources=sorted({s for p in portfolios for s in p.sources}),
        funds=out_funds,
        equities=stocks,
        warnings=warnings,
    )
