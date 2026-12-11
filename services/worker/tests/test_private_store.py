"""Each portfolio's statement summaries and trade log are its own.

Needs the local Postgres (docker compose up -d); skipped without it, and never run against
a remote database. Everything happens in one transaction that is rolled back.
"""

from datetime import date
from decimal import Decimal

import pytest

from sunday_worker import private_store as ps
from sunday_worker.models import FundHolding, Portfolio, Source


def _statement(name: str, units: str) -> Portfolio:
    fund = FundHolding(isin="INF000T00001", scheme=name, account_ref="h", held_via=Source.CAMS,
                       units=Decimal(units), nav=Decimal(10), value=Decimal(units) * 10)
    return Portfolio(as_of=date(2026, 12, 1), sources=[Source.CAMS], funds=[fund])


def test_two_people_never_see_each_others_statements(conn):
    ps.ensure_portfolio(conn, "t-alice")
    ps.ensure_portfolio(conn, "t-bob")
    ps.save_import(conn, "t-alice", _statement("Alice Fund", "5"))
    ps.save_import(conn, "t-bob", _statement("Bob Fund", "7"))  # same source and date: no clash

    (_, a), = ps.latest_imports(conn, "t-alice")
    (_, b), = ps.latest_imports(conn, "t-bob")
    assert a.funds[0].scheme == "Alice Fund" and b.funds[0].scheme == "Bob Fund"

    assert ps.append_trades(conn, "t-alice", [{"key": "k1", "kind": "stock"}]) == 1
    assert ps.append_trades(conn, "t-bob", [{"key": "k1", "kind": "stock"}]) == 1  # same key, own log
    assert ps.append_trades(conn, "t-bob", [{"key": "k1", "kind": "stock"}]) == 0
    assert len(ps.read_trades(conn, "t-alice")) == 1


def test_unknown_or_demo_portfolios_are_refused(conn):
    with pytest.raises(ps.NoPortfolio):
        ps.save_import(conn, "t-nobody", _statement("X", "1"))
    with pytest.raises(ps.NoPortfolio):
        ps.latest_imports(conn, "demo")
