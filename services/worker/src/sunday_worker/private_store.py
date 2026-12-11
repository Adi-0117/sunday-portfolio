"""The private, PII-free inputs to `load --slug`, kept in the database, per portfolio.

Statement summaries (the normalized Portfolio model per source and date) and the Zerodha
trade log used to live only as files in private/. The cloud worker has no such folder, so
the database is now where they're read from; local imports still also write the JSON file
as a backup on the laptop.
"""

from __future__ import annotations

import json
from pathlib import Path

from .models import Portfolio


class NoPortfolio(LookupError):
    pass


def portfolio_id(conn, slug: str) -> int:
    """The portfolio's id; it must exist (the web app makes one at a person's first sign-in)."""
    row = conn.execute("SELECT id FROM portfolios WHERE slug = %s AND NOT is_demo", (slug,)).fetchone()
    if row is None:
        raise NoPortfolio(slug)
    return row[0]


def ensure_portfolio(conn, slug: str, name: str = "My portfolio") -> int:
    conn.execute("INSERT INTO portfolios (slug, name) VALUES (%s, %s) ON CONFLICT (slug) DO NOTHING", (slug, name))
    return portfolio_id(conn, slug)


def save_import(conn, slug: str, p: Portfolio) -> None:
    conn.execute(
        """
        INSERT INTO portfolio_imports (portfolio_id, source, as_of, data) VALUES (%s, %s, %s, %s)
        ON CONFLICT (portfolio_id, source, as_of) DO UPDATE SET data = excluded.data, imported_at = now()
        """,
        (portfolio_id(conn, slug), p.sources[0].value, p.as_of, p.model_dump_json()),
    )


def latest_imports(conn, slug: str) -> list[tuple[str, Portfolio]]:
    """Newest summary per source, as ("<source>-<date>", Portfolio)."""
    rows = conn.execute(
        """
        SELECT DISTINCT ON (source) source, as_of, data FROM portfolio_imports
        WHERE portfolio_id = %s ORDER BY source, as_of DESC
        """,
        (portfolio_id(conn, slug),),
    ).fetchall()
    return [(f"{s}-{a.isoformat()}", Portfolio.model_validate(d)) for s, a, d in rows]


def append_trades(conn, slug: str, entries: list[dict]) -> int:
    """Add new trade-log entries; returns how many were new."""
    pid, new = portfolio_id(conn, slug), 0
    for e in entries:
        cur = conn.execute(
            "INSERT INTO kite_trade_log (portfolio_id, key, entry) VALUES (%s, %s, %s) "
            "ON CONFLICT (portfolio_id, key) DO NOTHING",
            (pid, e["key"], json.dumps(e)),
        )
        new += cur.rowcount
    return new


def read_trades(conn, slug: str) -> list[dict]:
    return [r[0] for r in conn.execute(
        "SELECT entry FROM kite_trade_log WHERE portfolio_id = %s ORDER BY seen_at, key",
        (portfolio_id(conn, slug),)).fetchall()]


def upload_files(conn, slug: str, folder: Path, trade_log: Path) -> tuple[int, int]:
    """One-time move of the laptop's private JSON files and trade log into the database."""
    from .kite import read_log

    ensure_portfolio(conn, slug)
    n = 0
    for f in sorted(folder.glob("*.json")):
        save_import(conn, slug, Portfolio.model_validate_json(f.read_text(encoding="utf-8")))
        n += 1
    return n, append_trades(conn, slug, read_log(trade_log))
