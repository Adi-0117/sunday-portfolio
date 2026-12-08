"""Generate the public demo portfolio (data/demo/portfolio.json).

Everything here is synthetic: the account refs, ISINs and NAV paths are
made up, and the scheme names are generic. It exists so the public repo and
the deployed demo work without anyone's real money. Deterministic (fixed
seed), so re-running it produces an identical file.

    python -m sunday_worker.demo_seed
"""

from __future__ import annotations

import random
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from .models import EquityHolding, FundHolding, Portfolio, Source, Transaction, TxnKind

AS_OF = date(2026, 11, 30)
OUT = Path(__file__).resolve().parents[4] / "data" / "demo" / "portfolio.json"

# (isin, scheme, amc, monthly SIP, start (y, m), start NAV, annual drift, monthly vol, held via)
FUNDS = [
    ("INF000DEMO01", "Demo Flexi Cap Fund - Direct Growth", "Demo AMC One", 5000, (2023, 1), 48.0, 0.14, 0.045, Source.CAMS),
    ("INF000DEMO02", "Demo Nifty 50 Index Fund - Direct Growth", "Demo AMC Two", 3000, (2022, 6), 150.0, 0.12, 0.030, Source.KFINTECH),
    ("INF000DEMO03", "Demo Small Cap Fund - Direct Growth", "Demo AMC One", 2000, (2024, 3), 92.0, 0.18, 0.050, Source.CDSL),
    ("INF000DEMO04", "Demo Banking & PSU Debt Fund - Direct Growth", "Demo AMC Three", 1500, (2024, 9), 21.0, 0.07, 0.004, Source.CAMS),
]  # fmt: skip

EQUITIES = [
    ("INE000DEMO01", "DEMOBANK", "Demo Bank Ltd", 12, 1640.0),
    ("INE000DEMO02", "DEMOTECH", "Demo Technologies Ltd", 8, 1810.0),
    ("INE000DEMO03", "DEMOPOWER", "Demo Power Ltd", 40, 352.0),
]


def _q(x: float, places: str = "0.0001") -> Decimal:
    return Decimal(str(x)).quantize(Decimal(places), rounding=ROUND_HALF_UP)


def _months(start: tuple[int, int], end: date):
    y, m = start
    while (y, m) <= (end.year, end.month):
        yield date(y, m, 5)
        m += 1
        if m == 13:
            y, m = y + 1, 1


CATEGORIES = {
    "INF000DEMO01": "Equity Scheme - Flexi Cap Fund",
    "INF000DEMO02": "Other Scheme - Index Funds",
    "INF000DEMO03": "Equity Scheme - Small Cap Fund",
    "INF000DEMO04": "Debt Scheme - Banking and PSU Fund",
}


def build() -> Portfolio:
    rng = random.Random(6)  # seed picked so demo returns look like real funds
    funds = []
    for i, (isin, scheme, amc, sip, start, nav0, drift, vol, via) in enumerate(FUNDS):
        nav, units, txns = nav0, Decimal(0), []
        for d in _months(start, AS_OF):
            nav *= 1 + drift / 12 + rng.gauss(0, vol)
            u = _q(sip / nav, "0.001")
            units += u
            txns.append(
                Transaction(date=d, kind=TxnKind.SIP, amount=Decimal(sip), units=u, price=_q(nav))
            )
        value = _q(float(units) * nav, "0.01")
        funds.append(
            FundHolding(
                isin=isin,
                amfi_code=f"9{i:05d}",
                scheme=scheme,
                amc=amc,
                category=CATEGORIES[isin],
                account_ref=f"demo{i:08d}",
                held_via=via,
                units=units,
                nav=_q(nav),
                value=value,
                cost=Decimal(sip * len(txns)),
                transactions=txns,
            )
        )
    equities = [
        EquityHolding(
            isin=isin,
            symbol=sym,
            exchange="NSE",
            name=name,
            account_ref="demo-demat",
            held_via=Source.CDSL,
            quantity=Decimal(qty),
            price=_q(px, "0.01"),
            value=_q(qty * px, "0.01"),
        )
        for isin, sym, name, qty, px in EQUITIES
    ]
    return Portfolio(as_of=AS_OF, sources=[Source.DEMO], funds=funds, equities=equities)


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(build().model_dump_json(indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT}")
