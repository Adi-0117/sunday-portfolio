from datetime import date
from decimal import Decimal

from openpyxl import Workbook

from sunday_worker.merge import merge
from sunday_worker.models import EquityHolding, Portfolio, Source, TxnKind
from sunday_worker.tradebook import parse, read_table

HEAD = ["symbol", "isin", "trade_date", "exchange", "segment", "series", "trade_type", "auction",
        "quantity", "price", "trade_id", "order_id", "order_execution_time"]


def row(sym, isin, day, typ, qty, price, tid, seg="EQ"):
    return [sym, isin, day, "NSE", seg, "EQ", typ, "false", qty, price, tid, f"ORD{tid}", f"{day}T10:00:00"]


def test_csv_buys_sells_dedupe_and_segments(tmp_path):
    a = [HEAD,
         row("DEMOBANK", "INE000DEMO01", "2025-06-02", "buy", "10", "1500.00", "1001"),
         row("DEMOBANK", "INE000DEMO01", "2025-09-15", "buy", "5", "1600.50", "1002"),
         row("DEMOFUT", "INE000DEMO09", "2025-09-15", "buy", "50", "10", "1003", seg="FO")]
    b = [HEAD,
         row("DEMOBANK", "INE000DEMO01", "2025-09-15", "buy", "5", "1600.50", "1002"),  # same trade again
         row("DEMOBANK", "INE000DEMO01", "2026-01-10", "sell", "3", "1700", "1004")]
    pa, pb = tmp_path / "fy26.csv", tmp_path / "fy27.csv"
    for p, rows in ((pa, a), (pb, b)):
        p.write_text("\n".join(",".join(r) for r in rows), encoding="utf-8")
    port = parse([read_table(pa), read_table(pb)])
    (e,) = port.equities
    assert e.quantity == Decimal(12) and e.held_via == Source.ZERODHA_TRADEBOOK
    assert [(t.kind, t.units, t.amount) for t in e.transactions] == [
        (TxnKind.BUY, Decimal(10), Decimal("15000.00")),
        (TxnKind.BUY, Decimal(5), Decimal("8002.50")),
        (TxnKind.SELL, Decimal(3), Decimal("5100.00")),
    ]
    assert port.as_of == date(2026, 1, 10)
    assert any("1 rows skipped" in w for w in port.warnings)


def test_no_pii_survives_xlsx(tmp_path):
    wb = Workbook()
    ws = wb.active
    ws.append(["Client ID", "ZZ9999"])
    ws.append(["Client Name", "Test Person Name"])
    ws.append(["Tradebook for Equity from 2025-04-01 to 2026-03-31"])
    ws.append([])
    ws.append([h.replace("_", " ").title() for h in HEAD])  # Title Case headers
    ws.append(row("DEMOBANK", "INE000DEMO01", "2025-06-02", "buy", 10, 1500, "777123456"))
    path = tmp_path / "tradebook-ZZ9999-EQ.xlsx"
    wb.save(path)
    port = parse([read_table(path)])
    dumped = port.model_dump_json()
    for secret in ("ZZ9999", "Test Person Name", "777123456", "ORD777123456", "10:00:00"):
        assert secret not in dumped
    assert port.equities[0].transactions[0].amount == Decimal("15000.00")


def _stmt(qty: str) -> Portfolio:
    return Portfolio(as_of=date(2026, 12, 8), sources=[Source.CDSL], equities=[EquityHolding(
        isin="INE000DEMO01", symbol="DEMOBANK", account_ref="x", held_via=Source.CDSL,
        quantity=Decimal(qty), price=Decimal(1640), value=Decimal(qty) * 1640)])


def _trades() -> Portfolio:
    rows = [HEAD, row("DEMOBANK", "INE000DEMO01", "2025-06-02", "buy", "12", "1500", "1")]
    return parse([rows])


def test_merge_attaches_history_but_keeps_statement_prices():
    m = merge([_stmt("12"), _trades()])
    (e,) = m.equities
    assert e.held_via == Source.CDSL and e.price == Decimal(1640) and e.quantity == Decimal(12)
    assert len(e.transactions) == 1
    assert m.as_of == date(2026, 12, 8)  # the statement's date, not the last trade's


def test_merge_refuses_history_that_does_not_add_up():
    m = merge([_stmt("24"), _trades()])  # e.g. a 1:1 bonus the tradebook doesn't show
    assert m.equities[0].transactions == []
    assert any("add up to 12 shares but the statement shows 24" in w for w in m.warnings)


def test_trades_after_the_statement_roll_holdings_forward():
    rows = [HEAD,
            row("DEMOBANK", "INE000DEMO01", "2025-06-02", "buy", "12", "1500", "1"),
            row("DEMOBANK", "INE000DEMO01", "2026-12-10", "sell", "12", "1700", "2"),   # sold after statement
            row("DEMOTECH", "INE000DEMO02", "2026-12-10", "buy", "4", "900", "3")]      # bought after statement
    m = merge([_stmt("12"), parse([rows])])
    assert [(e.isin, e.quantity) for e in m.equities] == [("INE000DEMO02", Decimal(4))]
    assert any("DEMOBANK traded since the statement" in w and "sold out" in w for w in m.warnings)
    assert any("DEMOTECH bought after the last statement" in w for w in m.warnings)


def test_trade_on_the_day_before_a_weekend_statement_counts_as_unsettled():
    # Statement dated Saturday 2026-10-31; a Friday trade settles Monday, so it isn't in it yet.
    stmt = Portfolio(as_of=date(2026, 10, 31), sources=[Source.CDSL], equities=[EquityHolding(
        isin="INE000DEMO01", symbol="DEMOBANK", account_ref="x", held_via=Source.CDSL,
        quantity=Decimal(10), price=Decimal(1640), value=Decimal(16400))])
    rows = [HEAD,
            row("DEMOBANK", "INE000DEMO01", "2026-10-01", "buy", "10", "1500", "1"),
            row("DEMOBANK", "INE000DEMO01", "2026-10-30", "buy", "2", "1600", "2")]
    (e,) = merge([stmt, parse([rows])]).equities
    assert e.quantity == Decimal(12) and len(e.transactions) == 2
