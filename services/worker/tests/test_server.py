import json
import threading
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from sunday_worker import cli, server, service

TOKEN = "t" * 40


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("WORKER_TOKEN", TOKEN)
    return TestClient(server.app)


def auth(token=TOKEN):
    return {"X-Worker-Token": token}


def test_health_is_open_and_says_nothing(client):
    assert client.get("/health").json() == {"ok": True}


def test_every_other_route_needs_the_token(client):
    for method, path, body in [("post", "/ask", {"question": "What is NAV?", "slug": "me"}),
                               ("post", "/kite-sync", {"request_token": "abcdefgh12", "slug": "me"}),
                               ("post", "/gmail-sync", {"slug": "me"}),
                               ("post", "/refresh", None), ("get", "/refresh", None)]:
        for headers in [{}, auth("wrong"), auth(TOKEN + "x"), auth("")]:
            r = client.request(method.upper(), path, json=body, headers=headers)
            assert r.status_code == 401, (path, headers)


def test_no_configured_token_refuses_everything(monkeypatch):
    monkeypatch.delenv("WORKER_TOKEN", raising=False)
    c = TestClient(server.app)
    body = {"question": "What is NAV?", "slug": "me"}
    assert c.post("/ask", json=body, headers=auth("")).status_code == 401
    monkeypatch.setenv("WORKER_TOKEN", "short")
    assert c.post("/ask", json=body, headers=auth("short")).status_code == 401


def test_docs_pages_are_off(client):
    for path in ["/docs", "/redoc", "/openapi.json"]:
        assert client.get(path).status_code == 404


def test_inputs_are_checked(client):
    assert client.post("/ask", json={"question": "x", "slug": "me"}, headers=auth()).status_code == 422
    assert client.post("/ask", json={"question": "x" * 501, "slug": "me"}, headers=auth()).status_code == 422
    for bad in ["short", "has space 123", "a" * 65, "abc;rm -rf"]:
        r = client.post("/kite-sync", json={"request_token": bad, "slug": "me"}, headers=auth())
        assert r.status_code == 422
    assert client.post("/refresh", json={"trigger": "evil"}, headers=auth()).status_code == 422


def test_ask_and_kite_reach_the_worker_functions(client, monkeypatch):
    monkeypatch.setattr(cli, "ask_json", lambda q, slug: {"blocks": [], "q": q, "slug": slug})
    monkeypatch.setattr(cli, "kite_sync", lambda t, slug: {"ok": True, "len": len(t), "slug": slug})
    r = client.post("/ask", json={"question": "What is NAV?", "slug": "p-ab12"}, headers=auth()).json()
    assert r["q"] == "What is NAV?" and r["slug"] == "p-ab12"
    r = client.post("/kite-sync", json={"request_token": "abcdefgh12", "slug": "me"}, headers=auth())
    assert r.json() == {"ok": True, "len": 10, "slug": "me"}


def test_every_personal_route_needs_a_well_formed_slug(client):
    for path, body in [("/ask", {"question": "What is NAV?"}),
                       ("/ask-story/stream", {"kind": "world", "ref": "7", "question": "Why?"}),
                       ("/kite-sync", {"request_token": "abcdefgh12"}),
                       ("/gmail-sync", {}),
                       ("/import-statement", {"password": "pw", "pdf_b64": "JVBERi0xLjQ="})]:
        for slug in [None, "", "ME", "me; drop", "../x", "a" * 41]:
            b = body if slug is None else {**body, "slug": slug}
            assert client.post(path, json=b, headers=auth()).status_code == 422, (path, slug)


def test_refresh_never_overlaps(client, monkeypatch):
    gate = threading.Event()
    calls = []

    def slow(trigger, log):
        calls.append(trigger)
        gate.wait(5)

    monkeypatch.setattr(service, "refresh", slow)
    assert client.post("/refresh", json={"trigger": "open"}, headers=auth()).json() == {"started": True, "running": True}
    assert client.post("/refresh", headers=auth()).json() == {"started": False, "running": True}
    gate.set()
    for _ in range(50):
        if not server._refresh_lock.locked():
            break
        threading.Event().wait(0.05)
    assert calls == ["open"]
    assert not server._refresh_lock.locked()


def test_holdings_step_only_on_monday_india_time():
    def names(d):
        return [s for s, _ in service.steps_for(d)]

    # Sunday 20:00 UTC is Monday 01:30 in India.
    assert "fund holdings" in names(datetime(2026, 12, 6, 20, 0, tzinfo=UTC))
    assert "fund holdings" not in names(datetime(2026, 12, 6, 10, 0, tzinfo=UTC))


def test_a_failing_step_doesnt_stop_the_rest():
    lines = []
    failed = service.run_steps([("bad", ["no-such-command"]), ("also bad", ["no-such-either"])], log=lines.append)
    assert failed == ["bad", "also bad"]
    assert any(line.startswith("== also bad") for line in lines)


def test_ask_story_streams_each_step_then_the_answer(client, monkeypatch):
    def fake(kind, ref, q, slug, progress=None):
        progress({"step": "reading"})
        progress({"step": "writing"})
        return {"blocks": [], "kind": kind, "ref": ref, "slug": slug}

    monkeypatch.setattr(cli, "ask_story_json", fake)
    body = {"kind": "world", "ref": "7", "question": "How did this happen?", "slug": "me"}
    r = client.post("/ask-story/stream", json=body, headers=auth())
    assert r.status_code == 200
    steps = [json.loads(line) for line in r.text.splitlines()]
    assert [s["step"] for s in steps] == ["reading", "writing", "done"]
    assert steps[-1]["result"]["ref"] == "7" and steps[-1]["result"]["slug"] == "me"
    assert client.post("/ask-story/stream", json=body).status_code == 401
    bad = {**body, "ref": "7; rm"}
    assert client.post("/ask-story/stream", json=bad, headers=auth()).status_code == 422


def test_ask_story_stream_ends_with_an_error_line(client, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("secret detail")

    monkeypatch.setattr(cli, "ask_story_json", boom)
    r = client.post("/ask-story/stream", json={"kind": "world", "ref": "7", "question": "Why?", "slug": "me"},
                    headers=auth())
    last = json.loads(r.text.splitlines()[-1])
    assert last == {"step": "error", "error": "RuntimeError"}  # no message leaks


def test_statement_upload_needs_the_token_and_never_echoes_the_password(client, monkeypatch):
    import base64

    seen = {}

    def fake(pdf, password, slug):
        seen["pdf"], seen["pw"], seen["slug"] = pdf, password, slug
        return {"ok": False, "error": "That password didn't open the statement."}

    monkeypatch.setattr(cli, "import_statement", fake)
    body = {"password": "SECRETPW1", "pdf_b64": base64.b64encode(b"%PDF-1.4 test").decode(), "slug": "p-ab12"}
    assert client.post("/import-statement", json=body).status_code == 401
    r = client.post("/import-statement", json=body, headers=auth())
    assert r.status_code == 200 and "SECRETPW1" not in r.text
    assert seen == {"pdf": b"%PDF-1.4 test", "pw": "SECRETPW1", "slug": "p-ab12"}
    bad = client.post("/import-statement", json={**body, "pdf_b64": "not base64!!"}, headers=auth())
    assert bad.json()["ok"] is False
    assert client.post("/import-statement", json={**body, "password": ""}, headers=auth()).status_code == 422


def test_statement_errors_never_quote_the_pdf_or_password(monkeypatch):
    from sunday_worker import cas_import

    def boom(f, pw):
        raise ValueError(f"bad file for PAN ABCDE1234F with {pw}")

    monkeypatch.setattr(cas_import, "import_cas_file", boom)
    out = cli.import_statement(b"%PDF-1.4 x", "SECRETPW1", "me")
    assert out["ok"] is False
    assert "SECRETPW1" not in out["error"] and "ABCDE1234F" not in out["error"]
    assert cli.import_statement(b"not a pdf", "pw", "me")["ok"] is False
    assert cli.import_statement(b"%PDF-1.4 x", "pw", "../other")["error"] == "Unknown portfolio."
