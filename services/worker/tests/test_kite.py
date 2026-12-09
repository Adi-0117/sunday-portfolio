from datetime import date
from decimal import Decimal

from sunday_worker.kite import append_log, log_transactions, read_log, snapshot, trade_log_entries
from sunday_worker.merge import merge, union
from sunday_worker.models import EquityHolding, FundHolding, Portfolio, Source, Transaction, TxnKind

TODAY = date(2026, 12, 9)

RAW = {
    "holdings": [
        {"tradingsymbol": "DEMOBANK", "exchange": "NSE", "isin": "INE000DEMO01", "quantity": 10, "t1_quantity": 2,
         "average_price": 1500.5, "last_price": 1640.0, "close_price": 1630.0, "user_id": "ZZ9999"},
        {"tradingsymbol": "GONE", "exchange": "NSE", "isin": "INE000DEMO09", "quantity": 0, "t1_quantity": 0,
         "average_price": 0, "last_price": 10},
    ],
    "trades": [
        {"trade_id": "55501", "order_id": "990001", "exchange_order_id": "880001", "tradingsymbol": "DEMOBANK",
         "exchange": "NSE", "transaction_type": "BUY", "average_price": 1645.0, "quantity": 3,
         "fill_timestamp": "2026-12-09 10:15:00"},
    ],
    "mf_holdings": [
        {"folio": "FOLIO123456", "fund": "Demo Flexi Cap Fund", "tradingsymbol": "INF000DEMO01",
         "average_price": 40.0, "last_price": 52.43, "last_price_date": "2026-12-08", "quantity": 110.5},
    ],
    "mf_orders": [
        {"order_id": "ord-uuid-1", "status": "COMPLETE", "tradingsymbol": "INF000DEMO01", "folio": "FOLIO123456",
         "transaction_type": "BUY", "variety": "sip", "amount": 524.3, "quantity": 10.0, "average_price": 52.43,
         "exchange_timestamp": "2026-12-05", "placed_by": "ZZ9999"},
        {"order_id": "ord-uuid-2", "status": "REJECTED", "tradingsymbol": "INF000DEMO01", "transaction_type": "BUY",
         "quantity": 0.0, "average_price": 0, "amount": 500},
    ],
}


def test_snapshot_and_log_keep_no_pii(tmp_path):
    snap = snapshot(RAW, TODAY)
    entries = trade_log_entries(RAW, TODAY, {"DEMOBANK": "INE000DEMO01"})
    log = tmp_path / "kite-trades.jsonl"
    assert append_log(log, entries) == 2
    assert append_log(log, entries) == 0  # same sync twice: nothing new
    blob = snap.model_dump_json() + log.read_text("utf-8")
    for secret in ("ZZ9999", "FOLIO123456", "55501", "990001", "880001", "ord-uuid-1"):
        assert secret not in blob
    (e,) = snap.equities
    assert (e.quantity, e.cost) == (Decimal(12), Decimal("18006.00"))  # settled + T1, avg x qty
    (f,) = snap.funds
    assert f.units == Decimal("110.5") and f.price_date == date(2026, 12, 8)
    assert [x["kind"] for x in read_log(log)] == ["buy", "sip"]


def _txn(day, kind, units, price):
    return Transaction(date=day, kind=kind, units=Decimal(units), price=Decimal(price),
                       amount=Decimal(units) * Decimal(price))


def test_union_counts_a_trade_once_across_sources():
    a = [_txn(date(2026, 1, 5), TxnKind.BUY, "5", "100")]
    b = [_txn(date(2026, 1, 5), TxnKind.BUY, "5", "100"), _txn(date(2026, 2, 1), TxnKind.BUY, "1", "110")]
    assert len(union(a, b)) == 2
    assert len(union(a + a, b)) == 3  # two identical fills on one day are two trades


def _cdsl(as_of, qty):
    return Portfolio(as_of=as_of, sources=[Source.CDSL], equities=[EquityHolding(
        isin="INE000DEMO01", symbol="DEMOBANK", account_ref="x", held_via=Source.CDSL,
        quantity=Decimal(qty), price=Decimal(1500), value=Decimal(qty) * 1500)])


def test_kite_snapshot_with_history_and_todays_trade():
    snap = snapshot(RAW, TODAY)  # 12 shares held before today
    hist = {"INE000DEMO01": [_txn(date(2025, 6, 2), TxnKind.BUY, "12", "1500"),
                             _txn(TODAY, TxnKind.BUY, "3", "1645")]}  # today's buy, not in holdings yet
    m = merge([_cdsl(date(2026, 10, 31), "12"), snap], stock_log=hist)
    (e,) = m.equities
    assert e.held_via == Source.KITE and e.quantity == Decimal(15) and e.cost is None
    assert len(e.transactions) == 2


def test_stock_without_matching_history_keeps_broker_average_cost():
    snap = snapshot(RAW, TODAY)
    m = merge([snap], stock_log={"INE000DEMO01": [_txn(date(2025, 6, 2), TxnKind.BUY, "5", "1500")]})
    (e,) = m.equities
    assert e.transactions == [] and e.cost == Decimal("18006.00")
    assert any("using the broker's average price" in w for w in m.warnings)


def test_stock_missing_from_newer_holdings_is_dropped_as_sold():
    snap = Portfolio(as_of=TODAY, sources=[Source.KITE], equities=[])
    m = merge([_cdsl(date(2026, 10, 31), "12"), snap])
    assert m.equities == []
    assert any("treated as sold" in w for w in m.warnings)


def _cams(units):
    return Portfolio(as_of=date(2026, 11, 30), sources=[Source.CAMS], funds=[FundHolding(
        isin="INF000DEMO01", scheme="Demo Flexi Cap Fund", account_ref="x", held_via=Source.CAMS,
        units=Decimal(units), nav=Decimal(50), value=Decimal(units) * 50, price_date=date(2026, 11, 30),
        transactions=[_txn(date(2026, 11, 5), TxnKind.SIP, units, "50")])])


def test_coin_fund_rolls_forward_when_orders_explain_the_units():
    fund_log = log_transactions(trade_log_entries(RAW, TODAY, {}), "fund")
    m = merge([_cams("100.5"), snapshot(RAW, TODAY)], fund_log=fund_log)
    (f,) = m.funds
    assert f.units == Decimal("110.5") and f.price_date == date(2026, 12, 8) and len(f.transactions) == 2


def test_coin_fund_keeps_statement_when_an_order_was_missed():
    m = merge([_cams("90"), snapshot(RAW, TODAY)], fund_log={})
    (f,) = m.funds
    assert f.units == Decimal(90) and len(f.transactions) == 1
    assert any("Keeping the statement until they match" in w for w in m.warnings)
