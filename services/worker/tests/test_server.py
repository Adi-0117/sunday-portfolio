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
    for method, path, body in [("post", "/ask", {"question": "What is NAV?"}),
                               ("post", "/kite-sync", {"request_token": "abcdefgh12"}),
                               ("post", "/refresh", None), ("get", "/refresh", None)]:
        for headers in [{}, auth("wrong"), auth(TOKEN + "x"), auth("")]:
            r = client.request(method.upper(), path, json=body, headers=headers)
            assert r.status_code == 401, (path, headers)


def test_no_configured_token_refuses_everything(monkeypatch):
    monkeypatch.delenv("WORKER_TOKEN", raising=False)
    c = TestClient(server.app)
    assert c.post("/ask", json={"question": "What is NAV?"}, headers=auth("")).status_code == 401
    monkeypatch.setenv("WORKER_TOKEN", "short")
    assert c.post("/ask", json={"question": "What is NAV?"}, headers=auth("short")).status_code == 401


def test_docs_pages_are_off(client):
    for path in ["/docs", "/redoc", "/openapi.json"]:
        assert client.get(path).status_code == 404


def test_inputs_are_checked(client):
    assert client.post("/ask", json={"question": "x"}, headers=auth()).status_code == 422
    assert client.post("/ask", json={"question": "x" * 501}, headers=auth()).status_code == 422
    for bad in ["short", "has space 123", "a" * 65, "abc;rm -rf"]:
        assert client.post("/kite-sync", json={"request_token": bad}, headers=auth()).status_code == 422
    assert client.post("/refresh", json={"trigger": "evil"}, headers=auth()).status_code == 422


def test_ask_and_kite_reach_the_worker_functions(client, monkeypatch):
    monkeypatch.setattr(cli, "ask_json", lambda q: {"blocks": [], "q": q})
    monkeypatch.setattr(cli, "kite_sync", lambda t: {"ok": True, "len": len(t)})
    assert client.post("/ask", json={"question": "What is NAV?"}, headers=auth()).json()["q"] == "What is NAV?"
    assert client.post("/kite-sync", json={"request_token": "abcdefgh12"}, headers=auth()).json() == {"ok": True, "len": 10}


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
