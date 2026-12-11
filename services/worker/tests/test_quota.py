"""The daily cap on AI questions, and tracing each question's calls to its person.

Needs the local Postgres (docker compose up -d); skipped without it. Rolled back afterwards.
"""

import pytest

from sunday_worker import private_store as ps
from sunday_worker import quota
from sunday_worker.llm import Call, _trace, traced_to, untraced


def test_cap_stops_the_question_after_the_limit(conn, monkeypatch):
    monkeypatch.setenv("AI_DAILY_QUESTIONS", "2")
    pid = ps.ensure_portfolio(conn, "t-capped")
    assert quota.take(conn, "t-capped", "ask") == pid
    assert quota.take(conn, "t-capped", "story") == pid
    with pytest.raises(quota.LimitReached, match="2 questions for today"):
        quota.take(conn, "t-capped", "ask")
    assert quota.asked_today(conn, pid) == 2  # the refused one isn't counted


def test_yesterdays_questions_dont_count(conn, monkeypatch):
    monkeypatch.setenv("AI_DAILY_QUESTIONS", "1")
    pid = ps.ensure_portfolio(conn, "t-yesterday")
    conn.execute("INSERT INTO ai_questions (portfolio_id, kind, asked_at) VALUES (%s, 'ask', now() - interval '1 day')",
                 (pid,))
    assert quota.take(conn, "t-yesterday", "ask") == pid


def test_admins_are_not_capped(conn, monkeypatch):
    monkeypatch.setenv("AI_DAILY_QUESTIONS", "0")
    pid = ps.ensure_portfolio(conn, "t-admin")
    conn.execute("INSERT INTO users (email, portfolio_id, is_admin) VALUES ('t-admin@example.com', %s, true)", (pid,))
    assert quota.take(conn, "t-admin", "ask") == pid


def test_people_are_capped_separately(conn, monkeypatch):
    monkeypatch.setenv("AI_DAILY_QUESTIONS", "1")
    ps.ensure_portfolio(conn, "t-one")
    ps.ensure_portfolio(conn, "t-two")
    quota.take(conn, "t-one", "ask")
    quota.take(conn, "t-two", "ask")  # not refused: t-one's question isn't t-two's


def test_unknown_slug_is_not_capped_or_attributed(conn):
    assert quota.take(conn, "t-no-such-portfolio", "ask") is None


def test_calls_inside_a_question_are_traced_to_the_person(conn):
    pid = ps.ensure_portfolio(conn, "t-traced")
    call = Call(feature="t_quota", prompt="p", send_to_cloud_ok=True)
    with quota.question(conn, "t-traced", "ask"):
        inside = _trace(conn, call, None, status="error", error="x", latency_ms=1)
    outside = _trace(conn, call, None, status="error", error="x", latency_ms=1)
    rows = dict(conn.execute("SELECT id, portfolio_id FROM llm_traces WHERE id IN (%s, %s)",
                             (inside, outside)).fetchall())
    assert rows == {inside: pid, outside: None}


def test_trace_attribution_resets(conn):
    token = traced_to(123)
    untraced(token)
    call = Call(feature="t_quota", prompt="p", send_to_cloud_ok=True)
    tid = _trace(conn, call, None, status="error", error="x", latency_ms=1)
    assert conn.execute("SELECT portfolio_id FROM llm_traces WHERE id = %s", (tid,)).fetchone()[0] is None


def test_prune_forgets_old_questions_but_keeps_shared_work(conn):
    pid = ps.ensure_portfolio(conn, "t-prune")
    call = Call(feature="t_quota", prompt="p", send_to_cloud_ok=True)
    token = traced_to(pid)
    old_mine = _trace(conn, call, None, status="error", error="x", latency_ms=1)
    new_mine = _trace(conn, call, None, status="error", error="x", latency_ms=1)
    untraced(token)
    old_shared = _trace(conn, call, None, status="error", error="x", latency_ms=1)
    conn.execute("UPDATE llm_traces SET created_at = now() - interval '91 days' WHERE id IN (%s, %s)",
                 (old_mine, old_shared))
    quota.prune(conn)
    left = {r[0] for r in conn.execute("SELECT id FROM llm_traces WHERE id IN (%s, %s, %s)",
                                       (old_mine, new_mine, old_shared)).fetchall()}
    assert left == {new_mine, old_shared}
