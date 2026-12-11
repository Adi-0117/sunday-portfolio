"""The daily cap on AI questions (Ask and story questions), per person.

Adi pays for the Claude calls, so each person gets `AI_DAILY_QUESTIONS` (default 20) a day,
counted in India time. Admins are not capped. Shared work (Today, story cards, the quiz) is
written once for everyone and never counts.
"""

from __future__ import annotations

import os
from contextlib import contextmanager

from .llm import traced_to, untraced

DEFAULT_DAILY = 20


def daily_limit() -> int:
    try:
        return max(0, int(os.environ.get("AI_DAILY_QUESTIONS", DEFAULT_DAILY)))
    except ValueError:
        return DEFAULT_DAILY


TODAY_IN_INDIA = "date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'"


class LimitReached(Exception):
    """The person has used today's questions; the message is safe to show them."""


def _limit_message(limit: int) -> str:
    return (f"You've asked your {limit} questions for today. "
            "Questions open again at midnight (India time).")


def asked_today(conn, portfolio_id: int) -> int:
    row = conn.execute(f"SELECT count(*) FROM ai_questions WHERE portfolio_id = %s AND asked_at >= {TODAY_IN_INDIA}",
                       (portfolio_id,)).fetchone()
    return int(row[0])


def _is_admin(conn, portfolio_id: int) -> bool:
    row = conn.execute("SELECT 1 FROM users WHERE portfolio_id = %s AND is_admin AND revoked_at IS NULL",
                       (portfolio_id,)).fetchone()
    return row is not None


def take(conn, slug: str, kind: str) -> int | None:
    """Count one question against the person's day and return their portfolio id.

    Raises LimitReached when the day's questions are used up. Returns None (no cap, no
    attribution) for a slug without a real portfolio, such as the local demo.
    """
    pid_row = conn.execute("SELECT id FROM portfolios WHERE slug = %s AND NOT is_demo", (slug,)).fetchone()
    if pid_row is None:
        return None
    pid = pid_row[0]
    with conn.transaction():
        # One person's parallel questions queue here, so two can't both take the last one.
        conn.execute("SELECT pg_advisory_xact_lock(%s, %s)", (0x51A1, pid))
        limit = daily_limit()
        if not _is_admin(conn, pid) and asked_today(conn, pid) >= limit:
            raise LimitReached(_limit_message(limit))
        conn.execute("INSERT INTO ai_questions (portfolio_id, kind) VALUES (%s, %s)", (pid, kind))
    return pid


@contextmanager
def question(conn, slug: str, kind: str):
    """Take one question from the day's allowance and trace every LLM call inside to it."""
    pid = take(conn, slug, kind)
    token = traced_to(pid)
    try:
        yield pid
    finally:
        untraced(token)


KEEP_DAYS = 90  # the privacy page says questions are kept this long


def prune(conn, days: int = KEEP_DAYS) -> tuple[int, int]:
    """Forget people's questions (prompts hold their holdings) and the cap's counts after `days`."""
    with conn.transaction():
        traces = conn.execute("DELETE FROM llm_traces WHERE portfolio_id IS NOT NULL "
                              "AND created_at < now() - make_interval(days => %s)", (days,)).rowcount
        asked = conn.execute("DELETE FROM ai_questions WHERE asked_at < now() - make_interval(days => %s)",
                             (days,)).rowcount
    return traces, asked
