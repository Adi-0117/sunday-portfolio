from datetime import date
from decimal import Decimal

from sunday_worker.merge import merge
from sunday_worker.models import (
    EquityHolding,
    FundHolding,
    Portfolio,
    Source,
    Transaction,
    TxnKind,
)
from sunday_worker.nav import parse_navall


def _fund(src, value, txns=0):
    return FundHolding(
        isin="INF000DEMO01", scheme="Demo", account_ref="x", held_via=src,
        units=Decimal(1), nav=Decimal(value), value=Decimal(value),
        transactions=[Transaction(date=date(2026, 7, 1), kind=TxnKind.SIP, amount=Decimal(100))]
        * txns,
    )


def test_merge_prefers_history_then_newest():
    cams = Portfolio(as_of=date(2026, 12, 8), sources=[Source.CAMS], funds=[_fund(Source.CAMS, 110, 1)])
    cdsl = Portfolio(
        as_of=date(2026, 10, 31), sources=[Source.CDSL], funds=[_fund(Source.CDSL, 100)],
        equities=[EquityHolding(isin="INE000DEMO01", account_ref="y", held_via=Source.CDSL,
                                quantity=Decimal(2), price=Decimal(50), value=Decimal(100))],
    )
    m = merge([cdsl, cams])
    assert m.as_of == date(2026, 12, 8)
    assert len(m.funds) == 1 and m.funds[0].held_via == Source.CAMS
    assert m.funds[0].price_date == date(2026, 12, 8)
    assert m.equities[0].price_date == date(2026, 10, 31)


NAVALL = """Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date

Open Ended Schemes(Equity Scheme - Flexi Cap Fund)

Demo Mutual Fund

100001;INF000DEMO01;-;Demo Flexi Cap Fund;Direct Plan;Growth;52.4318;07-Dec-2026
100002;INF000DEMO02;INF000DEMO03;Demo Flexi Cap Fund;Direct Plan;IDCW;N.A.;07-Dec-2026
"""


def test_parse_navall():
    rows = parse_navall(NAVALL)
    r = rows["INF000DEMO01"]
    assert r.nav == Decimal("52.4318") and r.date == date(2026, 12, 7)
    assert r.category == "Equity Scheme - Flexi Cap Fund"
    assert r.amc == "Demo Mutual Fund"
    assert r.plan == "Direct Plan · Growth"
    assert "INF000DEMO02" not in rows  # N.A. NAV skipped


def test_clean_equity_name():
    from sunday_worker.db import clean_equity_name

    assert clean_equity_name("SAMPLE RAJ LIMITED # NEW EQUITY") == "Sample Raj Limited"
    assert clean_equity_name("DEMOTEK LIMITED EQUITY SHARES (") == "Demotek Limited"
    assert clean_equity_name("EXAMPLE INDUSTRIES LIMITED - EQUI") == "Example Industries Limited"
    assert clean_equity_name("EQTY SHARES - NEW EQUITY SHARE") is None


def test_find_twin_and_history():
    from sunday_worker.nav import find_twin, parse_history

    text = """Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date
Open Ended Schemes(Debt Scheme - Liquid Fund)
Demo Mutual Fund
1;INF000DEMOA1;-;Demo Liquid Fund;Direct Plan;Growth Option;4123.55;07-Dec-2026
2;INF000DEMOA2;-;Demo Liquid Fund;Regular Plan;Growth Option;4098.10;07-Dec-2026
3;-;INF000DEMOA3;Demo Liquid Fund;Regular Plan;IDCW Daily;1003.47;07-Dec-2026
4;INF000DEMOA4;-;Demo Liquid Fund;;;10;14-Apr-2015
"""
    rows = parse_navall(text)
    assert find_twin(rows, "Demo Liquid Fund", "direct").isin == "INF000DEMOA1"
    assert find_twin(rows, "Demo Liquid Fund", "regular").isin == "INF000DEMOA2"  # not IDCW

    hist = """Scheme Code;NAV Name;Plan;Option;ISIN Div Payout/ISIN Growth;ISIN Div Reinvestment;Net Asset Value;Date
Demo Mutual Fund
1;Demo Liquid Fund-Direct Growth;Direct Plan;GROWTH;INF000DEMOA1;;4120.00;03-Dec-2026
9;Other Fund;Direct Plan;GROWTH;INF000OTHER1;;12.5;03-Dec-2026
"""
    got = parse_history(hist, {"INF000DEMOA1"})
    assert got == [("INF000DEMOA1", date(2026, 12, 3), Decimal("4120.00"))]
