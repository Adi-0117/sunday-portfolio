"""Write a normalized Portfolio into Postgres (schema lives in apps/web/src/db/schema.ts)."""

from __future__ import annotations

import os
import re
from decimal import Decimal
from pathlib import Path

import psycopg
from dotenv import load_dotenv

from .models import Portfolio

REPO_ROOT = Path(__file__).resolve().parents[4]


_NAME_CUT = re.compile(r"\s*(#|\s-\s|\bEQUITY\b|\bEQTY\b|\bEQUI$).*$", re.IGNORECASE)


def clean_equity_name(raw: str | None) -> str | None:
    """'SAMPLE RAJ LIMITED # NEW EQUITY' -> 'Sample Raj Limited'. None if nothing useful is left."""
    if not raw:
        return None
    name = _NAME_CUT.sub("", raw).strip(" -#")
    if len(name) < 3:
        return None
    if name.isupper():
        name = " ".join(w if len(w) <= 3 and w in {"ITC", "LIC", "TVS", "ACC"} else w.capitalize()
                        for w in name.split())
    return name


def connect() -> psycopg.Connection:
    load_dotenv(REPO_ROOT / ".env")
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise SystemExit("DATABASE_URL is not set. Copy .env.example to .env at the repo root.")
    return psycopg.connect(url)


def _net_invested(txns) -> Decimal | None:
    """Buys minus sells, for stocks with trade history (None without it)."""
    if not txns:
        return None
    return sum((t.amount if t.kind == "buy" else -t.amount) for t in txns if t.amount is not None)


def load_portfolio(conn: psycopg.Connection, p: Portfolio, slug: str, name: str) -> int:
    """Replace the portfolio `slug` with `p`. Idempotent: re-running gives the same rows."""
    with conn.transaction():
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO portfolios (slug, name, is_demo, as_of, updated_at)
            VALUES (%s, %s, %s, %s, now())
            ON CONFLICT (slug) DO UPDATE
              SET name = EXCLUDED.name, is_demo = EXCLUDED.is_demo,
                  as_of = EXCLUDED.as_of, updated_at = now()
            RETURNING id
            """,
            (slug, name, slug == "demo", p.as_of),
        )
        pid = cur.fetchone()[0]

        # Instruments are shared reference data: insert, and only fill in gaps on conflict
        # so AMFI-cleaned names (from refresh-navs) aren't overwritten by raw statement text.
        for f in p.funds:
            cur.execute(
                """
                INSERT INTO instruments (isin, kind, name, amfi_code, amc, category)
                VALUES (%s, 'fund', %s, %s, %s, %s)
                ON CONFLICT (isin) DO UPDATE SET
                  amfi_code = COALESCE(instruments.amfi_code, EXCLUDED.amfi_code),
                  amc = COALESCE(instruments.amc, EXCLUDED.amc),
                  category = COALESCE(instruments.category, EXCLUDED.category)
                """,
                (f.isin, f.scheme, f.amfi_code, f.amc, f.category),
            )
        for e in p.equities:
            cur.execute(
                """
                INSERT INTO instruments (isin, kind, name, symbol, exchange)
                VALUES (%s, 'equity', %s, %s, %s)
                ON CONFLICT (isin) DO UPDATE SET
                  name = EXCLUDED.name,
                  symbol = COALESCE(EXCLUDED.symbol, instruments.symbol),
                  exchange = COALESCE(EXCLUDED.exchange, instruments.exchange)
                """,
                (e.isin, clean_equity_name(e.name) or e.symbol or e.isin, e.symbol, e.exchange),
            )

        cur.execute("DELETE FROM transactions WHERE portfolio_id = %s", (pid,))
        cur.execute("DELETE FROM holdings WHERE portfolio_id = %s", (pid,))

        for f in p.funds:
            cur.execute(
                """
                INSERT INTO holdings
                  (portfolio_id, isin, held_via, units, price, price_date, value, cost)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (pid, f.isin, f.held_via, f.units, f.nav, f.price_date or p.as_of, f.value,
                 f.cost),
            )
            cur.executemany(
                """
                INSERT INTO transactions (portfolio_id, isin, date, kind, amount, units, price)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                [(pid, f.isin, t.date, t.kind, t.amount, t.units, t.price)
                 for t in f.transactions],
            )
        for e in p.equities:
            cur.execute(
                """
                INSERT INTO holdings
                  (portfolio_id, isin, held_via, units, price, price_date, value, cost)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (pid, e.isin, e.held_via, e.quantity, e.price, e.price_date or p.as_of, e.value,
                 _net_invested(e.transactions) if e.transactions else e.cost),
            )
            cur.executemany(
                """
                INSERT INTO transactions (portfolio_id, isin, date, kind, amount, units, price)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                [(pid, e.isin, t.date, t.kind, t.amount, t.units, t.price) for t in e.transactions],
            )

        cur.execute(
            "INSERT INTO imports (portfolio_id, sources, as_of, warnings) "
            "VALUES (%s, %s, %s, %s::jsonb)",
            (pid, [str(s) for s in p.sources], p.as_of,
             psycopg.types.json.Json(p.warnings)),
        )
    return pid
