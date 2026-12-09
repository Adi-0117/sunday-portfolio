"""Zerodha tradebook (Console → Reports → Tradebook, equity segment) → buy/sell history.

The CAS statements give today's shares but not what you paid, so stocks had no invested
amount or return. The tradebook fills that in. It only contributes history: quantity and
price keep coming from the newest statement (see merge.py).

PII boundary: the Excel export starts with account details (client ID, name) above the
table, and every row carries trade and order IDs. We read only from the header row down,
and keep only date, buy/sell, quantity and price. Nothing else leaves this module.
"""

from __future__ import annotations

import csv
import io
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

from .models import EquityHolding, Portfolio, Source, Transaction, TxnKind

# Normalised header -> our field. Console has used both snake_case and Title Case.
_COLUMNS = {
    "symbol": "symbol",
    "isin": "isin",
    "trade_date": "date",
    "exchange": "exchange",
    "segment": "segment",
    "trade_type": "type",
    "quantity": "qty",
    "price": "price",
    "trade_id": "trade_id",  # used only to drop duplicate rows across overlapping files
}
ACCOUNT_REF = "zerodha-tradebook"  # one Kite account; no account number is stored


def _norm(h: object) -> str:
    return str(h or "").strip().lower().replace(" ", "_")


def _rows_from_table(table: list[list[object]]) -> list[dict[str, object]]:
    """Find the header row (it names symbol and isin) and read only what's below it."""
    for i, row in enumerate(table):
        heads = [_norm(c) for c in row]
        if "isin" in heads and "symbol" in heads:
            idx = {_COLUMNS[h]: j for j, h in enumerate(heads) if h in _COLUMNS}
            out = []
            for r in table[i + 1:]:
                if not any(str(c or "").strip() for c in r):
                    continue
                out.append({k: (r[j] if j < len(r) else None) for k, j in idx.items()})
            return out
    raise ValueError("no tradebook header row (with Symbol and ISIN) found")


def read_table(path: Path) -> list[list[object]]:
    if path.suffix.lower() in {".xlsx", ".xlsm"}:
        from openpyxl import load_workbook

        ws = load_workbook(path, read_only=True, data_only=True).active
        return [list(r) for r in ws.iter_rows(values_only=True)]
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    return [list(r) for r in csv.reader(io.StringIO(text))]


def _day(v: object) -> date:
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    s = str(v).strip()[:10]
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    raise ValueError(f"unreadable trade date {v!r}")


def parse(tables: list[list[list[object]]]) -> Portfolio:
    """One or more tradebook tables (e.g. one per financial year) → a history-only portfolio."""
    seen: set[str] = set()
    trades: dict[str, list[Transaction]] = defaultdict(list)
    symbols: dict[str, str] = {}
    exchanges: dict[str, str] = {}
    warnings: list[str] = []
    skipped = 0
    for table in tables:
        for r in _rows_from_table(table):
            seg = str(r.get("segment") or "EQ").strip().upper()
            if seg not in {"EQ", "EQUITY"}:
                skipped += 1
                continue
            tid = f"{r.get('exchange')}:{r.get('trade_id')}" if r.get("trade_id") else None
            if tid and tid in seen:
                continue
            if tid:
                seen.add(tid)
            try:
                isin = str(r["isin"]).strip().upper()
                qty = Decimal(str(r["qty"]).replace(",", ""))
                price = Decimal(str(r["price"]).replace(",", ""))
                day = _day(r["date"])
            except (InvalidOperation, KeyError, ValueError, TypeError):
                skipped += 1
                continue
            kind = TxnKind.BUY if str(r.get("type", "")).strip().lower() == "buy" else TxnKind.SELL
            trades[isin].append(Transaction(date=day, kind=kind, amount=(qty * price).quantize(Decimal("0.01")),
                                            units=qty, price=price))
            symbols[isin] = str(r.get("symbol") or "").strip()
            exchanges[isin] = str(r.get("exchange") or "").strip()
    if skipped:
        warnings.append(f"tradebook: {skipped} rows skipped (not equity cash, or unreadable)")
    if not trades:
        raise ValueError("no equity trades found")
    equities = []
    for isin, ts in trades.items():
        ts.sort(key=lambda t: t.date)
        held = sum((t.units if t.kind == TxnKind.BUY else -t.units) for t in ts)
        last = ts[-1].price
        equities.append(EquityHolding(
            isin=isin, symbol=symbols[isin] or None, exchange=exchanges[isin] or None, name=symbols[isin] or None,
            account_ref=ACCOUNT_REF, held_via=Source.ZERODHA_TRADEBOOK,
            quantity=held, price=last, value=(held * last).quantize(Decimal("0.01")), transactions=ts,
        ))
    return Portfolio(
        as_of=max(t.date for ts in trades.values() for t in ts),
        sources=[Source.ZERODHA_TRADEBOOK], equities=equities, warnings=warnings,
    )
