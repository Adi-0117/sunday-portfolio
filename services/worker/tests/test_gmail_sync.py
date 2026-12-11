"""Connect Gmail: which emails are trusted, and what a sync keeps.

The database tests use the local Postgres in one rolled-back transaction (skipped without it).
"""

import base64
from datetime import date
from decimal import Decimal

from sunday_worker import cas_import
from sunday_worker import gmail_sync as gs
from sunday_worker import private_store as ps
from sunday_worker.models import EquityHolding, Portfolio, Source

GMAIL_AUTH = "mx.google.com; dkim=pass header.i=@camsonline.com header.s=s1; spf=pass smtp.mailfrom=camsonline.com"


def headers(frm: str, auth: str | list[str] = GMAIL_AUTH) -> dict[str, list[str]]:
    return {"from": [frm], "authentication-results": auth if isinstance(auth, list) else [auth]}


def test_only_genuine_statement_senders_are_trusted():
    assert gs.trusted(headers("CAMS <donotreply@camsonline.com>"))
    sub = "mx.google.com; dkim=pass header.i=@mail.camsonline.com"
    assert gs.trusted(headers("donotreply@mail.camsonline.com", sub))
    # A lookalike domain, a failed or missing signature, or a signature for someone else: no.
    assert not gs.trusted(headers("x@camsonline.com.evil.io", "mx.google.com; dkim=pass header.i=@camsonline.com.evil.io"))
    assert not gs.trusted(headers("donotreply@camsonline.com", "mx.google.com; dkim=fail header.i=@camsonline.com"))
    assert not gs.trusted(headers("donotreply@camsonline.com", []))
    assert not gs.trusted(headers("donotreply@camsonline.com", "mx.google.com; dkim=pass header.i=@evil.io"))
    # A sender can't vouch for itself: only the result Gmail added counts.
    assert not gs.trusted(headers("donotreply@camsonline.com", "evil.io; dkim=pass header.i=@camsonline.com"))
    assert not gs.trusted(headers("friend@gmail.com", "mx.google.com; dkim=pass header.i=@gmail.com"))


def test_search_asks_only_for_statement_senders():
    q = gs.search_query(45)
    assert "cdslstatement.com" in q and "camsonline.com" in q and "newer_than:45d" in q and "filename:pdf" in q


def test_finds_nested_pdf_attachments():
    payload = {"parts": [
        {"mimeType": "text/plain", "body": {"data": "aGk"}},
        {"mimeType": "multipart/mixed", "parts": [
            {"filename": "CAS_Nov.PDF", "body": {"attachmentId": "a1"}},
            {"filename": "logo.png", "body": {"attachmentId": "a2"}},
        ]},
    ]}
    assert gs.pdf_parts(payload) == [{"attachmentId": "a1"}]


class FakeGmail:
    def __init__(self, messages: dict[str, dict]):
        self.messages = messages
        self.fetched: list[str] = []

    def search(self, query, limit):
        """Like Gmail: only messages from the domains in the query's from:(...)."""
        domains = query.split("from:(", 1)[1].split(")", 1)[0].split(" OR ")
        def sender(m):
            frm = next(h["value"] for h in m["payload"]["headers"] if h["name"] == "From")
            return frm.rsplit("@", 1)[-1].strip(">").lower()
        return [mid for mid, m in self.messages.items()
                if any(sender(m) == d or sender(m).endswith("." + d) for d in domains)]

    def message(self, mid):
        self.fetched.append(mid)
        return self.messages[mid]

    def attachment(self, mid, aid):
        return b"%PDF-1.4 fake statement"


def email(frm: str, auth: str = GMAIL_AUTH) -> dict:
    return {"payload": {
        "headers": [{"name": "From", "value": frm}, {"name": "Authentication-Results", "value": auth},
                    {"name": "Subject", "value": "Statement for Riya ABCDE1234F"}],
        "parts": [{"filename": "cas.pdf", "body": {"attachmentId": "att"}}],
    }}


def test_a_sync_keeps_only_the_summary_and_never_rereads(conn, monkeypatch):
    seen_passwords = []

    def fake_import(f, password):
        seen_passwords.append(password)
        return Portfolio(as_of=date(2026, 11, 30), sources=[Source.CDSL], equities=[EquityHolding(
            isin="INE000T00001", name="Test Ltd", account_ref="h", held_via=Source.CDSL,
            quantity=Decimal(3), price=Decimal(100), value=Decimal(300))])

    monkeypatch.setattr(cas_import, "import_cas_file", fake_import)
    ps.ensure_portfolio(conn, "t-riya")
    gmail = FakeGmail({
        "m1": email("eCAS@cdslstatement.com", "mx.google.com; dkim=pass header.i=@cdslstatement.com"),
        # Claims to be CDSL (so the search finds it) but is signed by someone else.
        "m2": email("eCAS@cdslstatement.com", "mx.google.com; dkim=pass header.i=@shady.example"),
    })
    out = gs.sync_mailbox(conn, "t-riya", gmail, "ABCDE1234F", first=True)
    assert out.imported == [{"source": "cdsl", "as_of": "2026-11-30", "funds": 0, "stocks": 1}]
    assert out.skipped == 1 and seen_passwords == ["ABCDE1234F"]  # the shady email was never opened

    saved = conn.execute(
        "SELECT i.data::text FROM portfolio_imports i JOIN portfolios p ON p.id = i.portfolio_id "
        "WHERE p.slug = 't-riya'").fetchall()
    assert len(saved) == 1 and "ABCDE1234F" not in saved[0][0] and "Riya" not in saved[0][0]
    outcomes = dict(conn.execute(
        "SELECT message_id, outcome FROM gmail_seen s JOIN portfolios p ON p.id = s.portfolio_id "
        "WHERE p.slug = 't-riya'").fetchall())
    assert outcomes == {"m1": "imported", "m2": "wrong-sender"}

    gmail.fetched.clear()
    again = gs.sync_mailbox(conn, "t-riya", gmail, "ABCDE1234F", first=False)
    assert again.imported == [] and gmail.fetched == []  # handled emails aren't fetched again


def test_an_unreadable_pdf_is_noted_without_its_contents(conn, monkeypatch):
    def boom(f, password):
        raise ValueError(f"bad password {password}")

    monkeypatch.setattr(cas_import, "import_cas_file", boom)
    ps.ensure_portfolio(conn, "t-riya")
    out = gs.sync_mailbox(conn, "t-riya", FakeGmail({"m1": email("a@camsonline.com")}), "ABCDE1234F", first=True)
    assert out.imported == [] and out.skipped == 1
    (outcome,) = conn.execute("SELECT outcome FROM gmail_seen WHERE message_id = 'm1'").fetchone()
    assert outcome == "unreadable"


def test_attachments_inline_in_the_message_are_read_too():
    data = base64.urlsafe_b64encode(b"%PDF-1.4 x").decode().rstrip("=")
    assert gs._b64url(data) == b"%PDF-1.4 x"
