"""The daily refresh as one routine, shared by the laptop script and the cloud worker.

Each step runs as its own `sunday <command>` process, so one failing step (a feed down,
BSE blocking a download) doesn't stop the others, and memory is returned after each.
Output goes to this process's log: the laptop's private/logs, or the private Space's logs.
A row in refresh_runs records each run, which also stops two runs overlapping.
"""

from __future__ import annotations

import os
import subprocess
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

STEPS: list[tuple[str, list[str]]] = [
    ("statement emails", ["gmail-sync"]),  # connected Gmail accounts; rebuilds those portfolios
    ("fund prices", ["nav-history"]),
    ("stock prices", ["stock-prices"]),
    ("news", ["news"]),
    ("world news", ["world-news"]),  # Today's daily dose; rewrites only stories with new reporting
    ("story cards", ["story-cards", "--top", "15"]),
    ("story threads", ["story-threads"]),  # rewritten only when a company's stories change
    ("news quiz", ["quiz"]),  # tops the week up to 5 questions; a no-op once it has them
    ("forget old questions", ["prune"]),  # people's AI questions are kept 90 days
]
MONDAY_STEPS = [("fund holdings", ["holdings"])]  # fund houses publish monthly; weekly is plenty
STEP_TIMEOUT_S = 15 * 60
STALE_RUN_HOURS = 2  # a run "in progress" for longer than this crashed; start a new one


def steps_for(now: datetime) -> list[tuple[str, list[str]]]:
    monday = now.astimezone(ZoneInfo("Asia/Kolkata")).weekday() == 0
    return STEPS + (MONDAY_STEPS if monday else [])


def start_run(conn, trigger: str) -> int | None:
    """Record a new run, or return None if one is already going."""
    with conn.transaction():
        conn.execute("LOCK TABLE refresh_runs IN EXCLUSIVE MODE")
        busy = conn.execute(
            "SELECT 1 FROM refresh_runs WHERE finished_at IS NULL "
            "AND started_at > now() - make_interval(hours => %s)",
            (STALE_RUN_HOURS,),
        ).fetchone()
        if busy:
            return None
        return conn.execute("INSERT INTO refresh_runs (trigger) VALUES (%s) RETURNING id", (trigger,)).fetchone()[0]


def run_steps(steps: list[tuple[str, list[str]]], log=print) -> list[str]:
    failed = []
    for label, args in steps:
        log(f"== {label}")
        try:
            p = subprocess.run(
                [sys.executable, "-m", "sunday_worker.cli", *args],
                check=False, capture_output=True, text=True, encoding="utf-8", errors="replace",
                timeout=STEP_TIMEOUT_S,
                env={**os.environ, "PYTHONIOENCODING": "utf-8"},  # Windows consoles default to cp1252
            )
            for line in (p.stdout + p.stderr).splitlines():
                log(f"   {line}")
            if p.returncode != 0:
                failed.append(label)
                log(f"!! {label} exited with {p.returncode}")
        except subprocess.TimeoutExpired:
            failed.append(label)
            log(f"!! {label} timed out")
    return failed


def refresh(trigger: str, log=print) -> dict:
    import json

    from .db import connect

    with connect() as conn:
        run_id = start_run(conn, trigger)
    if run_id is None:
        log("a refresh is already running")
        return {"started": False}
    failed = run_steps(steps_for(datetime.now().astimezone()), log)
    with connect() as conn:
        conn.execute("UPDATE refresh_runs SET finished_at = now(), failed = %s WHERE id = %s",
                     (json.dumps(failed), run_id))
    log(f"done{f'; failed: {failed}' if failed else ''}")
    return {"started": True, "id": run_id, "failed": failed}


def last_run(conn) -> dict | None:
    row = conn.execute(
        "SELECT id, trigger, started_at, finished_at, failed FROM refresh_runs ORDER BY id DESC LIMIT 1"
    ).fetchone()
    if not row:
        return None
    rid, trigger, started, finished, failed = row
    return {"id": rid, "trigger": trigger, "started_at": started.isoformat(),
            "finished_at": finished.isoformat() if finished else None, "failed": failed}
