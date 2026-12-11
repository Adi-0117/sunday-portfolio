"""A broker's own demat statement (Groww's monthly "Transaction and Holding Statement").

The statement is synthetic (data/demo/demat-statement.txt), laid out like Groww's.
"""

from datetime import date
from decimal import Decimal

import pytest

from sunday_worker import cas_import, statements
from sunday_worker import dp_statement as dp
from sunday_worker import gmail_sync as gs
from sunday_worker.db import REPO_ROOT
from sunday_worker.merge import merge
from sunday_worker.models import FundHolding, Portfolio, Source, Transaction, TxnKind

TEXT = (REPO_ROOT / "data" / "demo" / "demat-statement.txt").read_text(encoding="utf-8")


def test_reads_funds_and_stocks_even_with_an_isin_split_across_lines():
    p = dp.portfolio_from_text(TEXT, "groww")
    assert p.as_of == date(2026, 11, 30) and p.sources == [Source.DEMAT_STATEMENT]
    (f,) = p.funds
    assert (f.isin, f.scheme, f.units, f.nav, f.value) == (
        "INF000T01AB7", "DEMO NIFTY IF D-GROW", Decimal("125.50"), Decimal("20.00"), Decimal("2510.00"))
    (e,) = p.equities
    assert (e.isin, e.quantity, e.price) == ("INE000T01019", Decimal("12.00"), Decimal("250.25"))  # pledged included


def test_no_pii_survives():
    out = dp.portfolio_from_text(TEXT).model_dump_json()
    for secret in ("ABCDE1234F", "RIYA", "TESTWALA", "Sample Lane", "411001", "1208990000123456",
                   "9800000000", "riya@example.com", "SAMPLE PERSON"):
        assert secret not in out, secret


@pytest.mark.parametrize("broken", [
    TEXT.replace("Total 5513.00", "Total 5600.00"),  # rows don't add up to the total
    TEXT.replace("20.00 2510.00", "21.00 2510.00"),  # quantity x rate isn't the value
    TEXT.replace("30-11-2026 Closing Balance 125.50", "30-11-2026 Closing Balance 120.00"),  # history disagrees
])
def test_a_statement_that_does_not_add_up_is_refused(broken):
    with pytest.raises(dp.DematStatementMismatch):
        dp.portfolio_from_text(broken)


def test_other_pdfs_are_not_demat_statements():
    with pytest.raises(dp.NotADematStatement):
        dp.portfolio_from_text("CONTRACT NOTE CUM TAX INVOICE\nZerodha Broking Limited")


def test_read_statement_tries_the_cas_reader_first_then_this(monkeypatch):
    def not_a_cas(f, password):
        raise ValueError("not a CAS")

    monkeypatch.setattr(cas_import, "import_cas_file", not_a_cas)
    monkeypatch.setattr(dp, "read_demat_statement", lambda pdf, pw: dp.portfolio_from_text(TEXT))
    assert statements.read_statement(b"%PDF", "x").sources == [Source.DEMAT_STATEMENT]

    def not_this_either(pdf, pw):
        raise dp.NotADematStatement("no")

    monkeypatch.setattr(dp, "read_demat_statement", not_this_either)
    with pytest.raises(ValueError, match="not a CAS"):  # the CAS reader's error is the one reported
        statements.read_statement(b"%PDF", "x")


def test_a_newer_statement_updates_units_bought_since_the_cams_statement():
    cams = Portfolio(as_of=date(2026, 9, 30), sources=[Source.CAMS], funds=[FundHolding(
        isin="INF000T01AB7", scheme="Demo Nifty Index Fund - Direct Growth", account_ref="f", held_via=Source.CAMS,
        units=Decimal(100), nav=Decimal(19), value=Decimal(1900), price_date=date(2026, 9, 30),
        transactions=[Transaction(date=date(2026, 1, 5), kind=TxnKind.SIP, amount=Decimal(1500), units=Decimal(100),
                                  price=Decimal(15))])])
    p = merge([cams, dp.portfolio_from_text(TEXT)])
    (f,) = p.funds
    assert f.units == Decimal("125.50") and f.price_date == date(2026, 11, 30)
    assert f.scheme == "Demo Nifty Index Fund - Direct Growth"  # the full name from CAMS is kept
    assert any("fresh CAMS statement" in w for w in p.warnings)


def test_gmail_asks_for_the_monthly_statement_only():
    (domains, subject), = gs.BROKER_STATEMENTS
    q = gs.search_query(45, domains, subject)
    assert "groww.in" in q and 'subject:"Transaction and Holding Statement"' in q
    assert "groww.in" not in gs.search_query(45)  # not in the depository search (weekly reports)
