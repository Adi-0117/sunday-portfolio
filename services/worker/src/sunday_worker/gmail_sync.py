"""Connect Gmail: each day, pick up new statement emails and update the portfolio.

Also reads brokers' own monthly demat statements (BROKER_STATEMENTS, dp_statement.py) and
their contract notes (BROKER_DOMAINS, contract_note.py): trades show up the same evening
instead of with next month's statement.

Only emails from the depositories and fund registrars are searched for (CDSL, NSDL, CAMS,
KFintech), and one is used only if Gmail's own check says it really came from that domain
(DKIM pass). Their PDF attachments are opened in memory with the person's PAN and go
through the same PII-stripping importer as an upload; nothing from the email itself
(subject, body, addresses) is stored or logged, only the message id and what we did with it.

The person's Google refresh token and PAN are stored sealed (sealed.py) and opened only
for the length of one sync. Adi's decision, 2026-12-11.
"""

from __future__ import annotations

import base64
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

UA = "sunday-portfolio/0.1"
GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
TOKEN_URL = "https://oauth2.googleapis.com/token"

# Where statements come from. A sender must be one of these domains or a subdomain.
SENDER_DOMAINS = (
    "cdslstatement.com", "cdslindia.com", "cdslindia.co.in",
    "nsdl.co.in", "nsdl.com",
    "camsonline.com", "kfintech.com", "karvy.com",
)
# Brokers' own monthly demat statements (dp_statement.py), by sender and subject: the same
# senders also email weekly reports we don't read, which would crowd these out.
BROKER_STATEMENTS = ((("groww.in",), "Transaction and Holding Statement"),)
MAX_BROKER_STATEMENTS = 4
# Brokers whose contract notes we can read (contract_note.py): same-day trades.
BROKER_DOMAINS = ("zerodha.net", "zerodha.com")
MAX_NOTES = 40  # a busy trader gets one a trading day; statements are searched separately
FIRST_LOOK_DAYS = 120  # at connect: enough to find the latest monthly statement
DAILY_LOOK_DAYS = 45
MAX_MESSAGES = 8
MAX_PDF_BYTES = 4 * 1024 * 1024


class Revoked(Exception):
    """The person removed Sunday's access (or the token expired): they need to reconnect."""


class GmailError(Exception):
    pass


def search_query(days: int, domains: tuple[str, ...] = SENDER_DOMAINS, subject: str | None = None) -> str:
    q = f"has:attachment filename:pdf from:({' OR '.join(domains)}) newer_than:{days}d"
    return f'{q} subject:"{subject}"' if subject else q


def allowed_base(domain: str | None, domains: tuple[str, ...] = SENDER_DOMAINS) -> str | None:
    """The entry of `domains` this domain is (or is under), else None."""
    d = (domain or "").lower().strip(".")
    for base in domains:
        if d == base or d.endswith("." + base):
            return base
    return None


def from_domain(headers: dict[str, list[str]]) -> str | None:
    raw = (headers.get("from") or [""])[0]
    m = re.search(r"@([A-Za-z0-9.-]+)>?\s*$", raw.strip())
    return m.group(1).lower() if m else None


def dkim_pass_domains(headers: dict[str, list[str]]) -> set[str]:
    """Domains Gmail itself verified a DKIM signature for (its own Authentication-Results)."""
    out = set()
    for line in headers.get("authentication-results", []):
        if not line.strip().lower().startswith("mx.google.com"):
            continue  # only trust the result Gmail added, not one the sender wrote
        for m in re.finditer(r"dkim=pass\s+header\.(?:i|d)=@?([A-Za-z0-9.-]+)", line, re.IGNORECASE):
            out.add(m.group(1).lower())
    return out


def trusted(headers: dict[str, list[str]], domains: tuple[str, ...] = SENDER_DOMAINS) -> bool:
    base = allowed_base(from_domain(headers), domains)
    return base is not None and any(allowed_base(d, domains) == base for d in dkim_pass_domains(headers))


def header_map(payload: dict) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for h in payload.get("headers", []):
        out.setdefault(h.get("name", "").lower(), []).append(h.get("value", ""))
    return out


def pdf_parts(payload: dict) -> list[dict]:
    """Every PDF attachment in a message, however deeply nested."""
    found, stack = [], [payload]
    while stack:
        p = stack.pop()
        stack.extend(p.get("parts", []) or [])
        name = (p.get("filename") or "").lower()
        if name.endswith(".pdf") or p.get("mimeType") == "application/pdf":
            body = p.get("body", {}) or {}
            if body.get("attachmentId") or body.get("data"):
                found.append(body)
    return found


def _b64url(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


class Gmail:
    """The four Gmail calls we make, read-only. The access token lives only in this object."""

    def __init__(self, access_token: str):
        self._token = access_token

    @classmethod
    def from_refresh_token(cls, refresh_token: str) -> Gmail:
        data = urllib.parse.urlencode({
            "client_id": os.environ.get("AUTH_GOOGLE_ID", ""),
            "client_secret": os.environ.get("AUTH_GOOGLE_SECRET", ""),
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        }).encode()
        req = urllib.request.Request(TOKEN_URL, data=data, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return cls(json.load(r)["access_token"])
        except urllib.error.HTTPError as e:
            if e.code in (400, 401):  # invalid_grant: revoked, expired or password changed
                raise Revoked() from None
            raise GmailError(f"Google answered {e.code}") from None

    def _get(self, path: str, **params) -> dict:
        url = f"{GMAIL}/{path}" + (f"?{urllib.parse.urlencode(params)}" if params else "")
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {self._token}", "User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 401:
                raise Revoked() from None
            raise GmailError(f"Gmail answered {e.code}") from None

    def search(self, query: str, limit: int) -> list[str]:
        return [m["id"] for m in self._get("messages", q=query, maxResults=limit).get("messages", [])]

    def message(self, mid: str) -> dict:
        return self._get(f"messages/{urllib.parse.quote(mid)}", format="full")

    def attachment(self, mid: str, aid: str) -> bytes:
        return _b64url(self._get(f"messages/{urllib.parse.quote(mid)}/attachments/{urllib.parse.quote(aid)}")["data"])


@dataclass
class SyncResult:
    imported: list[dict] = field(default_factory=list)  # PII-free: source, as_of, counts
    trades: int = 0  # new trades from contract notes
    notes: int = 0  # contract notes read
    skipped: int = 0


def sync_mailbox(conn, slug: str, gmail, pan: str, first: bool) -> SyncResult:
    """Read new statement emails into this portfolio's saved imports. Doesn't rebuild it."""
    from .private_store import portfolio_id

    pid = portfolio_id(conn, slug)
    seen = {r[0] for r in conn.execute("SELECT message_id FROM gmail_seen WHERE portfolio_id = %s", (pid,))}
    result = SyncResult()
    days = FIRST_LOOK_DAYS if first else DAILY_LOOK_DAYS
    _sync_statements(conn, slug, pid, gmail, pan, search_query(days), SENDER_DOMAINS, MAX_MESSAGES, seen, result)
    for domains, subject in BROKER_STATEMENTS:
        _sync_statements(conn, slug, pid, gmail, pan, search_query(days, domains, subject), domains,
                         MAX_BROKER_STATEMENTS, seen, result)
    _sync_notes(conn, slug, pid, gmail, pan, days, seen, result)
    return result


def _sync_statements(conn, slug: str, pid: int, gmail, pan: str, query: str, domains: tuple[str, ...], limit: int,
                     seen: set[str], result: SyncResult) -> None:
    from .private_store import save_import
    from .statements import read_statement

    for mid in gmail.search(query, limit):
        if mid in seen:
            continue
        msg = gmail.message(mid)
        payload = msg.get("payload", {}) or {}
        outcome = "not-a-statement"
        if not trusted(header_map(payload), domains):
            outcome = "wrong-sender"
        else:
            for body in pdf_parts(payload):
                pdf = _b64url(body["data"]) if body.get("data") else gmail.attachment(mid, body["attachmentId"])
                if len(pdf) > MAX_PDF_BYTES or not pdf.startswith(b"%PDF"):
                    continue
                try:
                    p = read_statement(pdf, pan)
                except Exception:  # noqa: BLE001 - a non-statement PDF or another password; never echo it
                    outcome = "unreadable" if outcome != "imported" else outcome
                    continue
                save_import(conn, slug, p)
                outcome = "imported"
                result.imported.append({"source": p.sources[0].value, "as_of": p.as_of.isoformat(),
                                        "funds": len(p.funds), "stocks": len(p.equities)})
        if outcome != "imported":
            result.skipped += 1
        conn.execute(
            "INSERT INTO gmail_seen (portfolio_id, message_id, outcome) VALUES (%s, %s, %s) "
            "ON CONFLICT DO NOTHING", (pid, mid, outcome))
        seen.add(mid)


def _sync_notes(conn, slug: str, pid: int, gmail, pan: str, days: int, seen: set[str], result: SyncResult) -> None:
    """Contract notes from brokers: their trades go into the trade log (contract_note.py)."""
    from .contract_note import read_contract_note
    from .private_store import append_trades

    for mid in gmail.search(search_query(days, BROKER_DOMAINS), MAX_NOTES):
        if mid in seen:
            continue
        payload = gmail.message(mid).get("payload", {}) or {}
        outcome = "not-a-statement"
        if not trusted(header_map(payload), BROKER_DOMAINS):
            outcome = "wrong-sender"
        else:
            for body in pdf_parts(payload):
                pdf = _b64url(body["data"]) if body.get("data") else gmail.attachment(mid, body["attachmentId"])
                if len(pdf) > MAX_PDF_BYTES or not pdf.startswith(b"%PDF"):
                    continue
                try:
                    _, entries = read_contract_note(pdf, pan)
                except Exception:  # noqa: BLE001 - another broker's layout or password; never echo it
                    outcome = "unreadable" if outcome != "trades" else outcome
                    continue
                result.trades += append_trades(conn, slug, entries)
                result.notes += 1
                outcome = "trades"
        if outcome != "trades":
            result.skipped += 1
        conn.execute(
            "INSERT INTO gmail_seen (portfolio_id, message_id, outcome) VALUES (%s, %s, %s) "
            "ON CONFLICT DO NOTHING", (pid, mid, outcome))


def sync(slug: str) -> dict:
    """One person's sync: open their secrets, read new statements, rebuild if anything came in."""
    from .cli import reload
    from .db import connect
    from .sealed import data_key, unseal

    key = data_key()
    with connect() as conn:
        row = conn.execute(
            """SELECT g.refresh_token_sealed, g.pan_sealed, g.checked_at IS NULL FROM gmail_connections g
               JOIN portfolios p ON p.id = g.portfolio_id WHERE p.slug = %s AND g.status <> 'revoked'""",
            (slug,)).fetchone()
    if row is None:
        return {"ok": False, "error": "Gmail isn't connected."}
    token, pan = unseal(row[0], "gmail-token", key), unseal(row[1], "pan", key)
    if not token or not pan:
        return _finish(slug, "error", "Couldn't open the saved connection. Please reconnect Gmail.", ok=False)
    try:
        gmail = Gmail.from_refresh_token(token)
        with connect() as conn:
            result = sync_mailbox(conn, slug, gmail, pan, first=row[2])
    except Revoked:
        return _finish(slug, "revoked", "Gmail access was removed or expired. Reconnect to keep updating.", ok=False)
    except (GmailError, OSError) as e:
        return _finish(slug, "error", f"Couldn't reach Gmail ({type(e).__name__}). Will try again tomorrow.", ok=False)

    notes: list[str] = []
    waiting = False  # trades saved, but there's no statement yet to roll them forward from
    if result.imported or result.trades:
        rc, notes = reload(slug)
        if rc != 0:
            from .db import connect as _connect
            from .private_store import latest_imports

            with _connect() as conn:
                waiting = not latest_imports(conn, slug)
            if not waiting:
                return _finish(slug, "error", "New statements or trades found, but rebuilding the portfolio failed.",
                               ok=False)
    newest = max((i["as_of"] for i in result.imported), default=None)
    trades = f" {result.trades} new trade(s) from contract notes." if result.trades else ""
    if result.imported:
        note = f"Added {len(result.imported)} statement(s).{trades}"
    elif result.trades and waiting:
        note = (f"Saved {result.trades} trade(s) from contract notes. They'll show once a CDSL or NSDL "
                "statement is in.")
    elif result.trades:
        note = f"Added {result.trades} new trade(s) from contract notes."
    elif row[2]:  # the first check found nothing in 120 days: most likely the wrong mailbox
        note = ("No statements from CDSL, NSDL, CAMS or KFintech in this Gmail. If they go to a different "
                "address, disconnect and connect that one.")
    else:
        note = "No new statements."
    return _finish(slug, "ok", note, ok=True, newest=newest, imported=result.imported, notes=notes)


def _finish(slug: str, status: str, note: str, ok: bool, newest: str | None = None, **extra) -> dict:
    from .db import connect

    with connect() as conn:
        conn.execute(
            """UPDATE gmail_connections g SET status = %s, note = %s, checked_at = now(),
                 newest_statement = greatest(g.newest_statement, %s::date)
               FROM portfolios p WHERE p.id = g.portfolio_id AND p.slug = %s""",
            (status, note, newest, slug))
    return {"ok": ok, "status": status, "note": note, **extra} if ok else {"ok": False, "status": status, "error": note}


def connected_slugs() -> list[str]:
    from .db import connect

    with connect() as conn:
        return [r[0] for r in conn.execute(
            "SELECT p.slug FROM gmail_connections g JOIN portfolios p ON p.id = g.portfolio_id "
            "WHERE g.status <> 'revoked' ORDER BY p.slug")]
