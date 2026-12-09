"""The private, PII-free inputs to `load --me`, kept in the database.

Statement summaries (the normalized Portfolio model per source and date) and the Zerodha
trade log used to live only as files in private/. The cloud worker has no such folder, so
the database is now where they're read from; local imports still also write the JSON file
as a backup on the laptop.
"""

from __future__ import annotations

import json
from pathlib import Path

from .models import Portfolio


def save_import(conn, p: Portfolio) -> None:
    conn.execute(
        """
        INSERT INTO portfolio_imports (source, as_of, data) VALUES (%s, %s, %s)
        ON CONFLICT (source, as_of) DO UPDATE SET data = excluded.data, imported_at = now()
        """,
        (p.sources[0].value, p.as_of, p.model_dump_json()),
    )


def latest_imports(conn) -> list[tuple[str, Portfolio]]:
    """Newest summary per source, as ("<source>-<date>", Portfolio)."""
    rows = conn.execute(
        """
        SELECT DISTINCT ON (source) source, as_of, data FROM portfolio_imports
        ORDER BY source, as_of DESC
        """
    ).fetchall()
    return [(f"{s}-{a.isoformat()}", Portfolio.model_validate(d)) for s, a, d in rows]


def append_trades(conn, entries: list[dict]) -> int:
    """Add new trade-log entries; returns how many were new."""
    new = 0
    for e in entries:
        cur = conn.execute(
            "INSERT INTO kite_trade_log (key, entry) VALUES (%s, %s) ON CONFLICT (key) DO NOTHING",
            (e["key"], json.dumps(e)),
        )
        new += cur.rowcount
    return new


def read_trades(conn) -> list[dict]:
    return [r[0] for r in conn.execute("SELECT entry FROM kite_trade_log ORDER BY seen_at, key").fetchall()]


def upload_files(conn, folder: Path, trade_log: Path) -> tuple[int, int]:
    """One-time move of the laptop's private JSON files and trade log into the database."""
    from .kite import read_log

    n = 0
    for f in sorted(folder.glob("*.json")):
        save_import(conn, Portfolio.model_validate_json(f.read_text(encoding="utf-8")))
        n += 1
    return n, append_trades(conn, read_log(trade_log))
