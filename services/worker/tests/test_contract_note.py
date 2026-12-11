"""Contract notes: trades read from the note, nothing personal kept, and holdings rolled forward.

The note is synthetic (data/demo/zerodha-contract-note.txt), laid out like a real Zerodha one.
"""

import json
from datetime import date
from decimal import Decimal

import pytest

from sunday_worker import contract_note as cn
from sunday_worker import gmail_sync as gs
from sunday_worker import private_store as ps
from sunday_worker.db import REPO_ROOT
from sunday_worker.kite import log_transactions, stock_log
from sunday_worker.merge import merge
from sunday_worker.models import EquityHolding, Portfolio, Source

NOTE = (REPO_ROOT / "data" / "demo" / "zerodha-contract-note.txt").read_text(encoding="utf-8")


def test_reads_every_trade_from_the_annexure():
    summary, entries = cn.entries_from_text(NOTE)
    assert summary.trade_date == date(2026, 12, 2) and summary.trades == 4 and summary.stocks == 2
    rows = [(e["symbol"], e["kind"], e["units"], e["price"], e["amount"], e["date"]) for e in entries]
    assert rows == [
        ("DEMOTECH", "buy", "6", "250.5", "1503.00", "2026-12-02"),  # buy totals come in brackets
        ("DEMOTECH", "buy", "4", "250.5", "1002.00", "2026-12-02"),
        ("SAMPLEBANK", "sell", "2", "99.25", "198.50", "2026-12-02"),  # identical rows both count
        ("SAMPLEBANK", "sell", "2", "99.25", "198.50", "2026-12-02"),
    ]
    assert len({e["key"] for e in entries}) == 4
    assert all(e["source"] == "contract_note" and e["asset"] == "stock" for e in entries)


def test_no_pii_survives():
    _, entries = cn.entries_from_text(NOTE)
    out = json.dumps(entries)
    for secret in ("ABCDE1234F", "RIYA", "TESTWALA", "TS9999", "Sample Lane", "411001",
                   "1100000012345678", "1300000098765432", "77000001", "66000001", "CNT-26"):
        assert secret not in out, secret


def test_a_row_that_does_not_add_up_refuses_the_whole_note():
    broken = NOTE.replace("B NSE 4 0.0000", "B NSE 3 0.0000")  # one buy row reads 3, summary says 10
    with pytest.raises(cn.ContractNoteMismatch):
        cn.entries_from_text(broken)
    missing = "\n".join(ln for ln in NOTE.splitlines() if "77000002" not in ln)
    with pytest.raises(cn.ContractNoteMismatch):
        cn.entries_from_text(missing)


def test_other_pdfs_are_not_contract_notes():
    with pytest.raises(cn.NotAContractNote):
        cn.entries_from_text("Consolidated Account Statement\nCDSL\n")
    with pytest.raises(cn.NotAContractNote):
        cn.entries_from_text(NOTE.replace("Date: 02/12/2026", ""))


def test_brokerage_is_taken_out_of_the_net_rate():
    note = (NOTE.replace("B NSE 6 0.0000 250.50 (1503.00)", "B NSE 6 3.0000 251.00 (1506.00)")
            .replace("10 250.5000 0.0000 250.5000 2505.00", "10 250.8000 0.3000 251.1000 2508.00"))
    _, entries = cn.entries_from_text(note)
    assert entries[0]["price"] == "250.5"  # 251.00 net rate minus 3.00 / 6 shares


def _cdsl(qty, cost=None, as_of=date(2026, 11, 30)):
    e = EquityHolding(isin="INE000T01019", symbol="DEMOTECH", name="Demotech", account_ref="h", held_via=Source.CDSL,
                      quantity=Decimal(qty), price=Decimal(250), value=Decimal(qty) * 250, price_date=as_of,
                      cost=None if cost is None else Decimal(cost))
    return Portfolio(as_of=as_of, sources=[Source.CDSL], equities=[e])


def test_trades_after_the_statement_roll_it_forward_without_full_history():
    _, entries = cn.entries_from_text(NOTE)
    p = merge([_cdsl(20, cost=4000)], stock_log=stock_log(entries))
    held = {e.symbol: e for e in p.equities}
    assert held["DEMOTECH"].quantity == 30  # 20 on the statement + 10 bought on 2 Dec
    assert held["DEMOTECH"].cost == Decimal("6505.00")  # 4000 + 2505
    assert "SAMPLEBANK" not in held  # sold shares we never saw held: nothing invented


def test_a_new_stock_bought_after_the_statement_is_added():
    _, entries = cn.entries_from_text(NOTE)
    other = Portfolio(as_of=date(2026, 11, 30), sources=[Source.CDSL], equities=[EquityHolding(
        isin="INE000T09999", name="Other", account_ref="h", held_via=Source.CDSL, quantity=Decimal(1),
        price=Decimal(1), value=Decimal(1), price_date=date(2026, 11, 30))])
    p = merge([other], stock_log=stock_log(entries), log_symbols={e["isin"]: e["symbol"] for e in entries})
    assert {e.symbol: e.quantity for e in p.equities}["DEMOTECH"] == 10


def test_the_same_trade_from_kite_and_a_contract_note_counts_once():
    _, entries = cn.entries_from_text(NOTE)
    kite = [{**e, "key": f"kite-{i}", "source": None} for i, e in enumerate(entries) if e["symbol"] == "DEMOTECH"]
    merged = stock_log([*kite, *entries])
    assert sum(t.units for t in merged["INE000T01019"]) == 10
    assert sum(t.units for t in log_transactions([*kite, *entries], "stock")["INE000T01019"]) == 20  # naive: double


class _NotesGmail:
    def __init__(self, messages):
        self.messages = messages

    def search(self, query, limit):
        return list(self.messages) if "zerodha.net" in query else []

    def message(self, mid):
        return self.messages[mid]

    def attachment(self, mid, aid):
        return b"%PDF-1.4 fake note"


def _mail(frm, signer):
    return {"payload": {
        "headers": [{"name": "From", "value": frm},
                    {"name": "Authentication-Results", "value": f"mx.google.com; dkim=pass header.i=@{signer}"}],
        "parts": [{"filename": "contract-notes.pdf", "body": {"attachmentId": "a"}}],
    }}


def test_gmail_sync_reads_contract_notes_into_the_trade_log(conn, monkeypatch):
    passwords = []

    def fake_read(pdf, password):
        passwords.append(password)
        return cn.entries_from_text(NOTE)

    monkeypatch.setattr(cn, "read_contract_note", fake_read)
    ps.ensure_portfolio(conn, "t-notes")
    gmail = _NotesGmail({
        "n1": _mail("no-reply@reportsmailer.zerodha.net", "reportsmailer.zerodha.net"),
        "n2": _mail("no-reply@reportsmailer.zerodha.net", "evil.example"),  # not signed by Zerodha
    })
    out = gs.sync_mailbox(conn, "t-notes", gmail, "ABCDE1234F", first=True)
    assert (out.notes, out.trades, out.skipped) == (1, 4, 1) and passwords == ["ABCDE1234F"]
    saved = json.dumps(ps.read_trades(conn, "t-notes"))
    assert "ABCDE1234F" not in saved and "TESTWALA" not in saved
    outcomes = dict(conn.execute(
        "SELECT message_id, outcome FROM gmail_seen s JOIN portfolios p ON p.id = s.portfolio_id "
        "WHERE p.slug = 't-notes'").fetchall())
    assert outcomes == {"n1": "trades", "n2": "wrong-sender"}
    again = gs.sync_mailbox(conn, "t-notes", gmail, "ABCDE1234F", first=False)
    assert again.notes == 0 and again.trades == 0


def test_brokers_are_searched_separately_from_statements():
    q = gs.search_query(45, gs.BROKER_DOMAINS)
    assert "zerodha.net" in q and "cdslstatement.com" not in q
    assert "zerodha.net" not in gs.search_query(45)
