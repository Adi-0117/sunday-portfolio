"""XIRR: the annualised return that accounts for *when* each SIP instalment went in.

A plain "(current value - invested) / invested" overstates nothing and
understates nothing only if all money went in on day one. With SIPs, the
money arrives month by month, so XIRR finds the yearly rate r at which
    sum( cashflow_i / (1 + r) ** (days_i / 365) ) == 0
where purchases are negative cash flows (money leaving you) and the current
value is a final positive cash flow (what you'd get if you sold today).
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from datetime import date


def _npv(rate: float, flows: list[tuple[float, float]]) -> float:
    return sum(cf / (1.0 + rate) ** t for t, cf in flows)


def _dnpv(rate: float, flows: list[tuple[float, float]]) -> float:
    return sum(-t * cf / (1.0 + rate) ** (t + 1) for t, cf in flows)


def xirr(cashflows: Iterable[tuple[date, float]]) -> float | None:
    """Return XIRR as a decimal (0.124 == 12.4% a year), or None if undefined.

    Undefined means all flows share one sign, there are fewer than two, or
    no root exists in (-99.99%, +1,000,000%).
    """
    cfs = sorted(((d, float(a)) for d, a in cashflows if a), key=lambda x: x[0])
    if len(cfs) < 2 or all(a > 0 for _, a in cfs) or all(a < 0 for _, a in cfs):
        return None

    t0 = cfs[0][0]
    flows = [((d - t0).days / 365.0, a) for d, a in cfs]

    # Newton-Raphson from a sensible guess, falling back to bisection.
    rate = 0.1
    for _ in range(100):
        f = _npv(rate, flows)
        df = _dnpv(rate, flows)
        if df == 0 or not math.isfinite(f) or not math.isfinite(df):
            break
        nxt = rate - f / df
        if nxt <= -0.9999 or not math.isfinite(nxt):
            break
        if abs(nxt - rate) < 1e-10:
            return nxt
        rate = nxt

    lo, hi = -0.9999, 10_000.0
    f_lo, f_hi = _npv(lo, flows), _npv(hi, flows)
    if f_lo * f_hi > 0:
        return None
    for _ in range(300):
        mid = (lo + hi) / 2
        f_mid = _npv(mid, flows)
        if abs(f_mid) < 1e-9 or (hi - lo) < 1e-12:
            return mid
        if f_lo * f_mid < 0:
            hi = mid
        else:
            lo, f_lo = mid, f_mid
    return (lo + hi) / 2
