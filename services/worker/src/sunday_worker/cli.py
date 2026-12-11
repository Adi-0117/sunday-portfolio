"""Command line entry point.

    sunday import-cas private/statements/cams.pdf          # prompts for the PDF password
    sunday summary private/portfolio/cams-2026-11-30.json
    sunday summary ../../data/demo/portfolio.json
    sunday load --me          # merge the latest import per source into the "me" portfolio
    sunday load --demo        # load the public demo portfolio
    sunday refresh-navs       # pull today's fund prices from AMFI
    sunday holdings           # look inside your funds (monthly portfolio disclosures)
    sunday nav-history        # daily prices for what-ifs (your funds, twins, yardsticks)
    sunday news               # fetch news feeds, tag stories to your companies
"""

from __future__ import annotations

import argparse
import getpass
import json
import os
import re
import sys
from datetime import date
from pathlib import Path

from dotenv import load_dotenv

from .analytics import Return, holding_return, invested, portfolio_return
from .models import Portfolio

REPO_ROOT = Path(__file__).resolve().parents[4]
PRIVATE_DIR = REPO_ROOT / "private" / "portfolio"
LAPTOP_SLUG = "me"  # laptop imports (import-cas, import-tradebook) are Adi's
SLUG_RE = re.compile(r"^[a-z0-9-]{1,40}$")  # what the web app hands us: "me" or "p-<random>"
# Holdings that steer the shared daily work (which stories get cards, quiz questions,
# threads): every real portfolio's, or the demo's when there are none (CI, a fresh laptop).
# Ranking stays in the database; models only ever see the story text.
HELD = """
  SELECT h.isin, h.value, i.kind FROM holdings h
  JOIN portfolios p ON p.id = h.portfolio_id JOIN instruments i ON i.isin = h.isin
  WHERE NOT p.is_demo OR NOT EXISTS (SELECT 1 FROM portfolios q
                                     JOIN holdings x ON x.portfolio_id = q.id WHERE NOT q.is_demo)
"""
DEMO_FILE = REPO_ROOT / "data" / "demo" / "portfolio.json"


def _ret(r: Return | None) -> str:
    return "n/a" if r is None else r.label()


def cmd_import_cas(args: argparse.Namespace) -> int:
    from .cas_import import import_cas

    password = args.password or getpass.getpass("CAS PDF password (usually your PAN): ")
    portfolio = import_cas(Path(args.pdf), password)
    PRIVATE_DIR.mkdir(parents=True, exist_ok=True)
    out = PRIVATE_DIR / f"{portfolio.sources[0]}-{portfolio.as_of.isoformat()}.json"
    out.write_text(portfolio.model_dump_json(indent=2), encoding="utf-8")
    save_private(portfolio)
    print(
        f"Imported {len(portfolio.funds)} funds, {len(portfolio.equities)} stocks "
        f"(₹{portfolio.total_value:,.0f}) -> {out.relative_to(REPO_ROOT)}"
    )
    for w in portfolio.warnings:
        print(f"  warning: {w}", file=sys.stderr)
    return 0


def cmd_import_tradebook(args: argparse.Namespace) -> int:
    """Zerodha Console tradebook(s) -> private/portfolio/zerodha_tradebook-<last trade>.json."""
    from .tradebook import parse, read_table

    files = [Path(f) for f in args.files] or sorted(
        f for f in (REPO_ROOT / "private" / "statements").glob("tradebook*")
        if f.suffix.lower() in {".csv", ".xlsx"}
    )
    if not files:
        print("No tradebook files in private/statements/. In Zerodha Console: Reports -> Tradebook, "
              "segment Equity, one download per financial year; save them there.", file=sys.stderr)
        return 1
    portfolio = parse([read_table(f) for f in files])
    PRIVATE_DIR.mkdir(parents=True, exist_ok=True)
    out = PRIVATE_DIR / f"{portfolio.sources[0]}-{portfolio.as_of.isoformat()}.json"
    out.write_text(portfolio.model_dump_json(indent=2), encoding="utf-8")
    save_private(portfolio)
    trades = sum(len(e.transactions) for e in portfolio.equities)
    held = sum(1 for e in portfolio.equities if e.quantity > 0)
    print(f"Read {trades} trades in {len(portfolio.equities)} stocks ({held} still held) "
          f"-> {out.relative_to(REPO_ROOT)}. Run `sunday load --me` to attach them.")
    for w in portfolio.warnings:
        print(f"  warning: {w}", file=sys.stderr)
    return 0


def cmd_summary(args: argparse.Namespace) -> int:
    p = Portfolio.model_validate_json(Path(args.json).read_text(encoding="utf-8"))
    print(f"As of {p.as_of}   total ₹{p.total_value:,.0f}   return {_ret(portfolio_return(p))}\n")
    if p.funds:
        print(f"{'Fund':<52}{'Invested':>12}{'Value':>12}{'Return':>14}")
        for h in sorted(p.funds, key=lambda h: h.value, reverse=True):
            print(
                f"{h.scheme[:50]:<52}{invested(h):>12,.0f}{h.value:>12,.0f}"
                f"{_ret(holding_return(h, p.as_of)):>14}"
            )
    if p.equities:
        print(f"\n{'Stock':<52}{'Qty':>12}{'Value':>12}")
        for e in sorted(p.equities, key=lambda e: e.value, reverse=True):
            label = e.symbol or e.name or e.isin
            print(f"{label[:50]:<52}{e.quantity:>12,.0f}{e.value:>12,.0f}")
    return 0


def save_private(portfolio: Portfolio, slug: str = LAPTOP_SLUG) -> None:
    """Statement summaries live in the database (the cloud worker reads them from there)."""
    from .db import connect
    from .private_store import ensure_portfolio, save_import

    with connect() as conn:
        ensure_portfolio(conn, slug)
        save_import(conn, slug, portfolio)


KITE_LOG = PRIVATE_DIR / "kite-trades.jsonl"  # old local trade log; `upload-private` moves it


def cmd_upload_private(args: argparse.Namespace) -> int:
    """One-time: copy private/portfolio/*.json and the trade log into the database."""
    from .db import connect
    from .private_store import upload_files

    with connect() as conn:
        n, t = upload_files(conn, LAPTOP_SLUG, PRIVATE_DIR, KITE_LOG)
    print(f"Saved {n} statement summaries and {t} new trade-log entries to the database.")
    return 0


def cmd_kite_sync(args: argparse.Namespace) -> int:
    """One Zerodha refresh: request token on stdin (never argv) -> snapshot + trades -> reload."""
    out = kite_sync(sys.stdin.readline().strip(), args.slug)
    print(json.dumps(out) if args.json else (out.get("error") or out))
    return 0 if out["ok"] else 1


def kite_sync(request_token: str, slug: str) -> dict:
    """Exchange the one-time token, read holdings and trades, end the session, reload.
    Returns {"ok": bool, ...}. The Zerodha access token lives only inside this call."""
    from datetime import date as _date

    from .db import connect
    from .kite import (
        KiteError,
        close_session,
        fetch_all,
        open_session,
        snapshot,
        trade_log_entries,
    )
    from .private_store import append_trades, save_import

    def done(ok: bool, **kw) -> dict:
        return {"ok": ok, **kw}

    if not (os.environ.get("KITE_API_KEY") and os.environ.get("KITE_API_SECRET")):
        return done(False, error="KITE_API_KEY and KITE_API_SECRET are not set")
    if not request_token.isalnum():
        return done(False, error="no request token received")
    if not SLUG_RE.match(slug):
        return done(False, error="unknown portfolio")
    try:
        token = open_session(request_token)
        try:
            raw = fetch_all(token)
        finally:
            close_session(token)
    except (KiteError, OSError) as e:
        return done(False, error=str(e))

    today = _date.today()
    snap = snapshot(raw, today)
    isin_of = {e.symbol: e.isin for e in snap.equities if e.symbol}
    with connect() as conn:  # symbols of stocks sold today are no longer in holdings
        cur = conn.cursor()
        cur.execute("SELECT symbol, isin FROM instruments WHERE kind = 'equity' AND symbol IS NOT NULL")
        for sym, isin in cur.fetchall():
            isin_of.setdefault(sym, isin)
    entries = trade_log_entries(raw, today, isin_of)
    with connect() as conn:
        save_import(conn, slug, snap)
        new = append_trades(conn, slug, entries)
    unmapped = sum(1 for t in raw["trades"] if t.get("tradingsymbol") not in isin_of)

    rc, notes = reload(slug)
    if unmapped:
        notes.append(f"warning: {unmapped} of today's trades had a symbol we couldn't match to a stock")
    if rc != 0:
        return done(False, error="Zerodha data saved, but reloading the portfolio failed", notes=notes)
    return done(True, stocks=len(snap.equities), funds=len(snap.funds), new_trades=new, notes=notes)


def cmd_load(args: argparse.Namespace) -> int:
    from .db import connect, load_portfolio
    from .merge import merge
    from .nav import refresh_navs

    if args.demo:
        slug, name = "demo", "Demo portfolio"
        labels = [DEMO_FILE.name]
        p = merge([Portfolio.model_validate_json(DEMO_FILE.read_text(encoding="utf-8"))])
    else:
        from .kite import log_transactions, stock_log
        from .private_store import latest_imports, read_trades

        slug = args.slug
        if not SLUG_RE.match(slug):
            print(f"Not a portfolio name: {slug!r}", file=sys.stderr)
            return 1
        with connect() as conn:
            name = (conn.execute("SELECT name FROM portfolios WHERE slug = %s", (slug,)).fetchone()
                    or ("My portfolio",))[0]
            found, log = latest_imports(conn, slug), read_trades(conn, slug)
        if not found:
            print("No statements imported yet. Upload one in the app, or run `sunday import-cas` "
                  "(laptop, portfolio \"me\").", file=sys.stderr)
            return 1
        labels = [label for label, _ in found]
        p = merge([part for _, part in found], stock_log=stock_log(log),
                  log_symbols={e["isin"]: e["symbol"] for e in log if e.get("asset") == "stock" and e.get("symbol")},
                  fund_log=log_transactions(log, "fund"))
    with connect() as conn:
        load_portfolio(conn, p, slug, name)
        print(
            f"Loaded '{slug}' from {', '.join(labels)}: "
            f"{len(p.funds)} funds, {len(p.equities)} stocks"
        )
        if args.demo and DEMO_DISCLOSURES.exists():
            load_demo_disclosures(conn)
        if args.demo:
            load_demo_prices(conn, p)
        if not args.no_navs:
            n = refresh_navs(conn)
            print(f"Updated {n} fund prices from AMFI")
            if not args.demo:
                from .stock_prices import Blocked, latest, store

                try:
                    print(f"Updated {store(conn, latest())} stock prices from BSE")
                except (Blocked, OSError) as e:
                    print(f"Stock prices not updated ({e}); run `sunday stock-prices` later", file=sys.stderr)
        for w in p.warnings:
            if w.startswith("note: "):
                print(f"  {w}")
            else:
                print(f"  warning: {w}", file=sys.stderr)
    return 0


def reload(slug: str) -> tuple[int, list[str]]:
    """Rebuild one portfolio from its saved statement summaries; returns (exit code, notes)."""
    import contextlib
    import io

    buf_out, buf_err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(buf_out), contextlib.redirect_stderr(buf_err):
        rc = cmd_load(argparse.Namespace(demo=False, slug=slug, no_navs=False))
    notes = [ln.strip().removeprefix("warning: ").removeprefix("note: ")
             for ln in (buf_out.getvalue() + buf_err.getvalue()).splitlines()
             if ln.strip().startswith(("note:", "warning:"))]
    return rc, notes


MAX_STATEMENT_BYTES = 4 * 1024 * 1024


def _upload_contract_note(pdf: bytes, password: str, slug: str) -> dict | None:
    """An uploaded PDF that isn't a CAS may be a broker's contract note. None if it isn't one."""
    from .contract_note import ContractNoteMismatch, NotAContractNote, read_contract_note
    from .db import connect
    from .private_store import NoPortfolio, append_trades, latest_imports

    try:
        summary, entries = read_contract_note(pdf, password)
    except NotAContractNote:
        return None
    except ContractNoteMismatch:
        return {"ok": False, "error": "That contract note didn't add up when read, so nothing was saved."}
    try:
        with connect() as conn:
            new = append_trades(conn, slug, entries)
            has_statement = bool(latest_imports(conn, slug))
    except NoPortfolio:
        return {"ok": False, "error": "Unknown portfolio."}
    notes: list[str] = []
    if has_statement:
        rc, notes = reload(slug)
        if rc != 0:
            return {"ok": False, "error": "The trades were saved, but reloading the portfolio failed.", "notes": notes}
    else:
        notes = ["These trades will show once a CDSL or NSDL statement is in."]
    return {"ok": True, "source": "contract note", "as_of": summary.trade_date.isoformat(),
            "funds": 0, "stocks": summary.stocks, "trades": new, "waiting": not has_statement, "notes": notes}


def import_statement(pdf: bytes, password: str, slug: str) -> dict:
    """A CAS PDF uploaded from the app: read in memory (never written anywhere), PII stripped
    by the importer, the summary saved like a laptop import, then the portfolio reloaded.
    Errors never echo the password or the statement's contents."""

    from .db import connect
    from .private_store import NoPortfolio, save_import
    from .statements import read_statement

    if not SLUG_RE.match(slug):
        return {"ok": False, "error": "Unknown portfolio."}
    if not pdf.startswith(b"%PDF") or len(pdf) > MAX_STATEMENT_BYTES:
        return {"ok": False, "error": "That doesn't look like a statement PDF (or it's over 4 MB)."}
    if not password or len(password) > 64:
        return {"ok": False, "error": "Enter the statement's password."}
    try:
        portfolio = read_statement(pdf, password)
    except Exception as e:  # noqa: BLE001 - casparser raises many types; the message may quote the PDF
        note = _upload_contract_note(pdf, password, slug)
        if note is not None:
            return note
        wrong = "password" in str(e).lower() or "decrypt" in str(e).lower()
        return {"ok": False, "error": "That password didn't open the statement." if wrong
                else "Couldn't read that statement. Is it a CAMS, KFintech, CDSL or NSDL CAS PDF, Groww's "
                     "monthly demat statement, or a Zerodha contract note?"}
    try:
        with connect() as conn:
            save_import(conn, slug, portfolio)
    except NoPortfolio:
        return {"ok": False, "error": "Unknown portfolio."}
    rc, notes = reload(slug)
    if rc != 0:
        return {"ok": False, "error": "The statement was saved, but reloading the portfolio failed.", "notes": notes}
    return {"ok": True, "source": portfolio.sources[0].value, "as_of": portfolio.as_of.isoformat(),
            "funds": len(portfolio.funds), "stocks": len(portfolio.equities), "notes": notes}


def cmd_import_statement(args: argparse.Namespace) -> int:
    """For the web app: {"password", "pdf_b64", "slug"} as JSON on stdin (never argv)."""
    import base64

    try:
        body = json.loads(sys.stdin.read())
        pdf = base64.b64decode(body["pdf_b64"], validate=True)
        out = import_statement(pdf, str(body["password"]), str(body["slug"]))
    except (ValueError, KeyError, TypeError):
        out = {"ok": False, "error": "That upload didn't make sense."}
    sys.stdout.write(json.dumps(out))
    return 0


def cmd_prune(args: argparse.Namespace) -> int:
    """Daily: forget people's AI questions older than 90 days."""
    from .db import connect
    from .quota import KEEP_DAYS, prune

    with connect() as conn:
        traces, asked = prune(conn)
    print(f"Forgot {traces} question trace(s) and {asked} question count(s) older than {KEEP_DAYS} days.")
    return 0


def cmd_gmail_sync(args: argparse.Namespace) -> int:
    """New statement emails -> portfolios, for one person (--slug) or everyone connected."""
    from .gmail_sync import connected_slugs, sync
    from .sealed import NoKey

    try:
        slugs = [args.slug] if args.slug else connected_slugs()
        if args.slug and not SLUG_RE.match(args.slug):
            raise ValueError("not a portfolio name")
        results = {s: sync(s) for s in slugs}
    except (NoKey, ValueError) as e:
        print(json.dumps({"ok": False, "error": str(e)}) if args.json else str(e), file=sys.stdout if args.json else sys.stderr)
        return 1
    if args.json:
        sys.stdout.write(json.dumps(results[args.slug] if args.slug else results))
        return 0
    for s, r in results.items():  # slugs only: no emails or statement details in the log
        print(f"{s}: {r.get('note') or r.get('error')}")
    print(f"Checked {len(results)} connected mailbox(es).")
    return 0 if all(r["ok"] or r["status"] == "revoked" for r in results.values()) else 1


def load_demo_disclosures(conn) -> None:
    import json

    from .disclosures import Constituent, SchemePortfolio, store_disclosure

    data = json.loads(DEMO_DISCLOSURES.read_text(encoding="utf-8"))
    with conn.transaction():
        for fund_isin, d in data.items():
            sp = SchemePortfolio(
                scheme_title=d["scheme_title"],
                as_of=date.fromisoformat(d["as_of"]),
                constituents=[Constituent(market_value_lakh=None, **c) for c in d["constituents"]],
            )
            store_disclosure(conn, fund_isin, sp, "demo")
    print(f"Loaded synthetic holdings for {len(data)} demo funds")


def load_demo_prices(conn, p: Portfolio) -> None:
    """Demo funds are synthetic: their price history is the NAV at each SIP plus today's."""
    rows = {(f.isin, t.date, t.price) for f in p.funds for t in f.transactions if t.price}
    rows |= {(f.isin, p.as_of, f.nav) for f in p.funds}
    with conn.transaction():
        cur = conn.cursor()
        cur.executemany(
            "INSERT INTO nav_history (isin, date, nav) VALUES (%s, %s, %s) "
            "ON CONFLICT (isin, date) DO UPDATE SET nav = EXCLUDED.nav",
            sorted(rows),
        )
        cur.execute(
            "UPDATE instruments SET growth_isin = isin, direct_growth_isin = isin "
            "WHERE isin = ANY(%s)",
            ([f.isin for f in p.funds],),
        )
        cur.execute(
            "INSERT INTO benchmarks (scope, key, isin, label) "
            "VALUES ('demo', 'nifty50', 'INF000DEMO02', 'Demo Nifty 50 index fund') "
            "ON CONFLICT (scope, key) DO UPDATE SET isin = EXCLUDED.isin, label = EXCLUDED.label"
        )
    print(f"Loaded {len(rows)} demo prices")


def cmd_refresh_navs(args: argparse.Namespace) -> int:
    from .db import connect
    from .nav import refresh_navs

    with connect() as conn:
        print(f"Updated {refresh_navs(conn)} fund prices from AMFI")
    return 0


def cmd_stock_prices(args: argparse.Namespace) -> int:
    from .db import connect
    from .stock_prices import Blocked, backfill, latest, store

    try:
        with connect() as conn:
            if args.days > 1:
                n = backfill(conn, args.days)
                print(f"Stored closing prices for {n} trading days (last {args.days} days) from BSE")
            else:
                rows = latest()
                if not rows:
                    print("No BSE price file in the last week")
                    return 1
                day = next(iter(rows.values())).date
                print(f"Updated {store(conn, rows)} stock prices from BSE (close of {day})")
    except Blocked as e:
        print(f"{e}. Not retrying. Use the Kite holdings CSV instead.")
        return 1
    return 0


DISCLOSURE_DIR = REPO_ROOT / "data" / "disclosures"  # public AMC files; gitignored (large)
DEMO_DISCLOSURES = REPO_ROOT / "data" / "demo" / "disclosures.json"


def cmd_holdings(args: argparse.Namespace) -> int:
    """Look inside every fund we hold: fetch/parse monthly disclosures and store constituents."""
    from .db import connect
    from .disclosures import (
        load_files,
        match_schemes,
        parse_workbook,
        source_for,
        store_disclosure,
    )

    inbox = DISCLOSURE_DIR / "inbox"
    inbox.mkdir(parents=True, exist_ok=True)

    with connect() as conn:
        cur = conn.cursor()
        cur.execute(
            "SELECT i.isin, i.name, i.amc FROM instruments i WHERE i.kind = 'fund' "
            "AND EXISTS (SELECT 1 FROM holdings h JOIN portfolios p ON p.id = h.portfolio_id "
            "            WHERE h.isin = i.isin AND NOT p.is_demo)"
        )
        held = {isin: (name, amc) for isin, name, amc in cur.fetchall()}
        if not held:
            print("No real funds in the database. Run `sunday load --me` first.")
            return 1

        # 1. Fetch automatically where the fund house allows scripts.
        files: list[tuple[str, bytes]] = []
        if not args.no_fetch:
            for src in {source_for(amc) for _, amc in held.values()} - {None}:
                if not src.fetch:
                    continue
                names = [n for n, amc in held.values() if source_for(amc) == src]
                try:
                    for fname, data in src.fetch(names):
                        (DISCLOSURE_DIR / src.key).mkdir(exist_ok=True)
                        (DISCLOSURE_DIR / src.key / fname).write_bytes(data)
                        print(f"Fetched {src.key}: {fname}")
                except Exception as e:  # noqa: BLE001 - one AMC failing shouldn't stop the rest
                    print(f"Could not fetch {src.key} automatically ({e}). Drop the file in {inbox}")
        # 2. Everything on disk: cached fetches + files dropped in the inbox.
        for folder in [inbox, *[p for p in DISCLOSURE_DIR.iterdir() if p.is_dir() and p != inbox]]:
            files += [(f"{folder.name}/{n}", b) for n, b in load_files(folder)]

        # 3. Parse, match by scheme name, keep the newest disclosure per fund.
        best: dict[str, tuple] = {}
        for fname, data in files:
            try:
                portfolios = parse_workbook(data)
            except Exception as e:  # noqa: BLE001
                print(f"  skipped {fname}: {e}")
                continue
            for fund_isin, sp in match_schemes(
                portfolios, {i: n for i, (n, _) in held.items()}
            ).items():
                if fund_isin not in best or (sp.as_of or date.min) > (best[fund_isin][0].as_of or date.min):
                    best[fund_isin] = (sp, fname)

        # Every equity line in every parsed scheme (not just ours) tells us a company's
        # industry, so direct stocks get a sector even when none of our funds holds them.
        industries: dict[str, str] = {}
        for _, data in files:
            for sp in parse_workbook(data):
                for c in sp.constituents:
                    if c.asset_type == "equity" and c.industry:
                        industries.setdefault(c.isin, c.industry)

        with conn.transaction():
            for fund_isin, (sp, fname) in best.items():
                store_disclosure(conn, fund_isin, sp, fname)
            cur.executemany(
                "UPDATE instruments SET industry = %s WHERE isin = %s AND kind = 'equity'",
                [(ind, isin) for isin, ind in industries.items()],
            )
            cur.execute(
                "SELECT count(*) FROM instruments WHERE kind = 'equity' AND industry IS NOT NULL"
            )
            print(f"Industries known for {cur.fetchone()[0]} stocks in the database")

    print()
    for isin, (name, amc) in sorted(held.items(), key=lambda kv: kv[1][0]):
        if isin in best:
            sp, fname = best[isin]
            kinds = {c.asset_type for c in sp.constituents}
            print(f"  ✓ {name}: {len(sp.constituents)} holdings ({', '.join(sorted(kinds))}), "
                  f"{sp.covered_pct:.1%} of the fund, as of {sp.as_of}")
            for w in sp.warnings:
                print(f"      warning: {w}")
        else:
            src = source_for(amc)
            where = src.page if src else "the fund house's website (search 'monthly portfolio')"
            print(f"  ✗ {name}: no disclosure yet. Download the latest monthly portfolio from\n"
                  f"      {where}\n      into {inbox}")
    return 0


def cmd_nav_history(args: argparse.Namespace) -> int:
    """Daily prices since your first investment for your funds, their twins and yardsticks."""
    from datetime import timedelta

    from .db import connect
    from .nav import fetch_history, refresh_navs

    with connect() as conn:
        refresh_navs(conn)  # resolves growth/direct twins and benchmark ISINs first
        cur = conn.cursor()
        cur.execute(
            """
            SELECT DISTINCT unnest(ARRAY[i.isin, i.growth_isin, i.direct_growth_isin])
            FROM instruments i
            JOIN holdings h ON h.isin = i.isin JOIN portfolios p ON p.id = h.portfolio_id
            WHERE i.kind = 'fund' AND NOT p.is_demo
            UNION SELECT isin FROM benchmarks WHERE scope = 'real'
            """
        )
        isins = {r[0] for r in cur.fetchall() if r[0]}
        cur.execute(
            "SELECT min(t.date) FROM transactions t JOIN portfolios p ON p.id = t.portfolio_id "
            "WHERE NOT p.is_demo"
        )
        first = cur.fetchone()[0]
        if not first:
            print("No transactions yet. Import a detailed CAS and run `sunday load --me` first.")
            return 1
        cur.execute(
            "SELECT isin, max(date) FROM nav_history WHERE isin = ANY(%s) AND date >= %s "
            "GROUP BY isin",
            (list(isins), first),
        )
        have = dict(cur.fetchall())
        # Resume after the oldest "latest price" we hold; start from scratch for new ISINs.
        start = first if len(have) < len(isins) else min(have.values()) + timedelta(days=1)
        end = date.today()
        if start > end:
            print("Price history is up to date.")
            return 0
        print(f"Downloading AMFI price history {start} → {end} for {len(isins)} funds")
        n = fetch_history(conn, isins, start, end)
        print(f"Stored {n} daily prices")
    return 0


def cmd_profiles(args: argparse.Namespace) -> int:
    """Wikipedia background for the companies you have the most money in."""
    import time

    from .db import connect
    from .profiles import fetch_profile

    with connect() as conn:
        cur = conn.cursor()
        # Exposure per company: direct stocks + each fund's value × the company's weight.
        cur.execute(
            """
            WITH me AS (
              SELECT h.isin, h.value, i.kind, i.name FROM holdings h
              JOIN portfolios p ON p.id = h.portfolio_id JOIN instruments i ON i.isin = h.isin
              WHERE NOT p.is_demo),
            latest AS (SELECT fund_isin, max(as_of) a FROM fund_disclosures GROUP BY 1),
            x AS (
              SELECT c.isin, c.name, me.value * c.pct_nav AS amt FROM me
              JOIN latest l ON l.fund_isin = me.isin
              JOIN fund_constituents c ON c.fund_isin = l.fund_isin AND c.as_of = l.a
              WHERE c.asset_type = 'equity'
              UNION ALL SELECT isin, name, value FROM me WHERE kind = 'equity')
            SELECT x.isin, max(x.name), sum(x.amt) FROM x
            LEFT JOIN company_profiles cp ON cp.isin = x.isin
              AND cp.fetched_at > now() - interval '30 days'
            WHERE cp.isin IS NULL
            GROUP BY x.isin ORDER BY sum(x.amt) DESC LIMIT %s
            """,
            (args.top,),
        )
        todo = cur.fetchall()
        found = 0
        for isin, name, _ in todo:
            try:
                prof = fetch_profile(name)
            except Exception as e:  # noqa: BLE001 - one lookup failing shouldn't stop the rest
                print(f"  ! {name}: {e}")
                continue
            with conn.transaction():
                cur.execute(
                    """
                    INSERT INTO company_profiles
                      (isin, status, source, title, description, extract, url, fetched_at)
                    VALUES (%s, %s, 'wikipedia', %s, %s, %s, %s, now())
                    ON CONFLICT (isin) DO UPDATE SET status = EXCLUDED.status,
                      title = EXCLUDED.title, description = EXCLUDED.description,
                      extract = EXCLUDED.extract, url = EXCLUDED.url, fetched_at = now()
                    """,
                    (isin, "found" if prof else "not_found",
                     prof.title if prof else None, prof.description if prof else None,
                     prof.extract if prof else None, prof.url if prof else None),
                )
            found += bool(prof)
            print(f"  {'✓' if prof else '·'} {name}" + (f" → {prof.title}" if prof else ""))
            time.sleep(0.5)
    print(f"Profiles: {found} found, {len(todo) - found} not found")
    return 0


def cmd_eval_profiles(args: argparse.Namespace) -> int:
    """Score the Wikipedia matcher against evals/profile_matching.json."""
    import json

    from .profiles import fetch_profile

    cases = json.loads((REPO_ROOT / "evals" / "profile_matching.json").read_text("utf-8"))["cases"]
    right = 0
    for c in cases:
        prof = fetch_profile(c["name"])
        got = prof.title if prof else None
        ok = got == c["expected_title"]
        right += ok
        print(f"  {'✓' if ok else '✗'} {c['name']!r}: expected {c['expected_title']!r}, got {got!r}")
    print()
    print(f"Accuracy: {right}/{len(cases)} ({right / len(cases):.0%})")
    return 0 if right == len(cases) else 1


def cmd_explain(args: argparse.Namespace) -> int:
    """AI explainers for your top companies, from their public Wikipedia text only."""
    import time

    from .db import connect
    from .explain import PublicCompanyContext, explain, fetch_article_text
    from .llm import LLMError

    with connect() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            WITH me AS (
              SELECT h.isin, h.value, i.kind FROM holdings h
              JOIN portfolios p ON p.id = h.portfolio_id JOIN instruments i ON i.isin = h.isin
              WHERE NOT p.is_demo),
            latest AS (SELECT fund_isin, max(as_of) a FROM fund_disclosures GROUP BY 1),
            x AS (
              SELECT c.isin, me.value * c.pct_nav AS amt FROM me
              JOIN latest l ON l.fund_isin = me.isin
              JOIN fund_constituents c ON c.fund_isin = l.fund_isin AND c.as_of = l.a
              WHERE c.asset_type = 'equity'
              UNION ALL SELECT isin, value FROM me WHERE kind = 'equity'),
            ranked AS (SELECT isin, sum(amt) amt FROM x GROUP BY isin)
            SELECT cp.isin, cp.title, cp.url, cp.body,
                   coalesce(i.name, (SELECT name FROM fund_constituents f WHERE f.isin = cp.isin LIMIT 1)),
                   coalesce(i.industry, (SELECT industry FROM fund_constituents f
                                         WHERE f.isin = cp.isin AND f.asset_type = 'equity' LIMIT 1))
            FROM ranked r JOIN company_profiles cp ON cp.isin = r.isin AND cp.status = 'found'
            LEFT JOIN instruments i ON i.isin = cp.isin
            LEFT JOIN company_explainers e ON e.isin = cp.isin
            WHERE e.isin IS NULL OR %s
            ORDER BY r.amt DESC LIMIT %s
            """,
            (args.force, args.top),
        )
        todo = cur.fetchall()
        for isin, title, url, body, name, industry in todo:
            try:
                if not body:
                    body = fetch_article_text(title)
                    with conn.transaction():
                        cur.execute("UPDATE company_profiles SET body = %s WHERE isin = %s", (body, isin))
                ctx = PublicCompanyContext(name or title, industry, title, body, url or "")
                content, m = explain(conn, ctx, subject=isin, model=args.model)
            except (LLMError, OSError) as e:  # OSError: timeouts and network errors
                print(f"  ! {title}: {type(e).__name__}: {e}")
                continue
            if not m["usable"]:
                print(f"  ✗ {title}: nothing in the summary survived the check; not saved")
                continue
            with conn.transaction():
                cur.execute(
                    """
                    INSERT INTO company_explainers (isin, model, content, grounded_rate, source_url, trace_id)
                    VALUES (%s, %s, %s::jsonb, %s, %s, %s)
                    ON CONFLICT (isin) DO UPDATE SET model = EXCLUDED.model, content = EXCLUDED.content,
                      grounded_rate = EXCLUDED.grounded_rate, source_url = EXCLUDED.source_url,
                      trace_id = EXCLUDED.trace_id, created_at = now()
                    """,
                    (isin, m["model_version"] or "unknown", json.dumps(content), m["grounded_rate"],
                     url, m["trace_id"]),
                )
            flag = " ⚠ banned phrase: " + ", ".join(m["banned"]) if m["banned"] else ""
            if m["dropped_claims"]:
                print(f"    dropped {len(m['dropped_claims'])} unsupported claim(s)")
            print(f"  ✓ {title}: grounded {m['grounded_rate']:.0%} of {m['evidence_checked']} quotes, "
                  f"{m['latency_ms'] / 1000:.1f}s{flag}")
            time.sleep(4)  # stay well inside the free tier's per-minute limit
    return 0


def cmd_eval_report(args: argparse.Namespace) -> int:
    """Markdown table: the latest complete eval run per generator model."""
    results = sorted((REPO_ROOT / "evals" / "results").glob("explainers-*.json"))
    latest: dict[str, dict] = {}
    for f in results:
        d = json.loads(f.read_text("utf-8"))
        versions = {r.get("model_version") for r in d["rows"] if r.get("model_version")}
        gen = ", ".join(sorted(v for v in versions if v)) or d["generator"]
        latest[gen] = d  # files sort by time, so the newest run per generator wins
    print("| Generator | Judge | Cases ok | Grounded | Must-mention | Specific peers | Faithful (raw) | "
          "Faithful (shown) | Banned | Median latency | Cost |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    for gen, d in latest.items():
        def f(v):
            return "–" if v is None else f"{v:.0%}"
        lat = d.get("median_latency_ms")
        print(f"| {gen} | {d['judge']} | {d['cases'] - d['errors']}/{d['cases']} | {f(d['grounded_rate'])} | "
              f"{f(d['must_mention'])} | {f(d.get('specific_peer_rate'))} | "
              f"{f(d.get('raw_faithfulness'))} | {f(d['faithfulness'])} | "
              f"{d['banned_total']} | {'–' if lat is None else f'{lat / 1000:.1f} s'} | "
              f"${d.get('cost_usd', 0):.4f} |")
    print()
    print("Faithful = share of claims supported by the source: raw = as the model wrote them, "
          "shown = after the app's check removed unsupported ones (runs before raw was measured show –).")
    return 0


def cmd_eval_explainers(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_explainers import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "explainer_cases.json",
                     REPO_ROOT / "evals" / "results", model=args.model)
    print()
    print(f"Run {s['run']}  generator={s['generator']}  judge={s['judge']}")
    print(f"  cases {s['cases']} (errors {s["errors"]}, judge errors {s["judge_errors"]})  grounded {s['grounded_rate']}  "
          f"must-mention {s['must_mention']}  specific peers {s['specific_peer_rate']}  "
          f"faithfulness raw {s['raw_faithfulness']} → shown {s['faithfulness']}  "
          f"banned {s['banned_total']}  median latency {s['median_latency_ms']} ms  "
          f"cost ${s['cost_usd']:.4f}")
    return 0


def cmd_news(args: argparse.Namespace) -> int:
    """Fetch publisher RSS feeds, flag tips, tag companies, group duplicate stories."""
    import time
    from datetime import timedelta

    from .db import connect
    from .news import FEEDS, AliasIndex, fetch_feed, is_tip, same_story

    with connect() as conn:
        cur = conn.cursor()
        # Tag against every company we know: direct stocks and everything inside our funds.
        cur.execute(
            """
            SELECT isin, name FROM instruments WHERE kind = 'equity'
            UNION SELECT DISTINCT ON (isin) isin, name FROM fund_constituents
            WHERE asset_type = 'equity' AND name <> ''
            """
        )
        index = AliasIndex.build(dict(cur.fetchall()))
        new_items = 0
        for source in FEEDS:
            try:
                items = fetch_feed(source)
            except Exception as e:  # noqa: BLE001 - one feed failing shouldn't stop the rest
                print(f"  ! {source}: {type(e).__name__}: {e}")
                continue
            added = 0
            for it in items:
                with conn.transaction():
                    cur.execute(
                        """
                        INSERT INTO news_items (source, url, title, snippet, published_at)
                        VALUES (%s, %s, %s, %s, %s)
                        ON CONFLICT (url) DO NOTHING RETURNING id
                        """,
                        (source, it.url, it.title, it.snippet, it.published_at),
                    )
                    row = cur.fetchone()
                    if not row:
                        continue
                    item_id = row[0]
                    added += 1
                    # Same story from another source within two days joins its cluster.
                    cur.execute(
                        "SELECT id, title, coalesce(cluster_id, id) FROM news_items "
                        "WHERE id <> %s AND published_at BETWEEN %s AND %s",
                        (item_id, it.published_at - timedelta(days=2),
                         it.published_at + timedelta(days=2)),
                    )
                    cluster = next((c for _, t, c in cur.fetchall() if same_story(t, it.title)), item_id)
                    cur.execute("UPDATE news_items SET cluster_id = %s WHERE id = %s", (cluster, item_id))
            print(f"  {source}: {len(items)} in feed, {added} new")
            new_items += added
            time.sleep(1)

        # Re-tag the last 30 days every run, so better aliases and tip rules apply to old
        # stories too. Cheap: a few hundred headlines.
        cur.execute(
            "SELECT id, title, coalesce(snippet, '') FROM news_items "
            "WHERE published_at > now() - interval '30 days'"
        )
        recent = cur.fetchall()
        with conn.transaction():
            cur.execute(
                "DELETE FROM news_mentions WHERE method = 'alias' AND item_id = ANY(%s)",
                ([r[0] for r in recent],),
            )
            for item_id, title, snippet in recent:
                cur.execute("UPDATE news_items SET is_tip = %s WHERE id = %s",
                            (is_tip(title, snippet), item_id))
                cur.executemany(
                    "INSERT INTO news_mentions (item_id, isin, matched) VALUES (%s, %s, %s) "
                    "ON CONFLICT DO NOTHING",
                    [(item_id, isin, alias) for isin, alias in index.tag(f"{title}. {snippet}").items()],
                )
        cur.execute(
            "SELECT count(*), count(DISTINCT cluster_id), count(*) FILTER (WHERE is_tip), "
            "(SELECT count(DISTINCT m.item_id) FROM news_mentions m JOIN news_items n "
            " ON n.id = m.item_id WHERE NOT n.is_tip) FROM news_items"
        )
        total, stories, tips, with_mentions = cur.fetchone()
    print(f"News: {new_items} new; {total} items as {stories} stories; {tips} tips/screens hidden; "
          f"{with_mentions} news items mention a company we track")
    return 0


def cmd_story_cards(args: argparse.Namespace) -> int:
    """AI cards for recent stories about companies you own (headline + snippet only)."""
    import time

    from .db import connect
    from .llm import LLMError
    from .news import FEEDS
    from .story import PublicStoryContext, write_card

    with connect() as conn:
        cur = conn.cursor()
        # Which stories: recent, not tips, mentioning a company you hold (directly or via a
        # fund). Picking them uses your holdings, but that happens here, locally.
        cur.execute(
            "WITH me AS (" + HELD + """),
            latest AS (SELECT fund_isin, max(as_of) a FROM fund_disclosures GROUP BY 1),
            exposure AS (
              SELECT isin, sum(amt) amt FROM (
                SELECT c.isin, me.value * c.pct_nav AS amt FROM me
                JOIN latest l ON l.fund_isin = me.isin
                JOIN fund_constituents c ON c.fund_isin = l.fund_isin AND c.as_of = l.a
                WHERE c.asset_type = 'equity'
                UNION ALL SELECT isin, value FROM me WHERE kind = 'equity') x GROUP BY isin),
            clusters AS (
              SELECT coalesce(n.cluster_id, n.id) cluster, min(n.id) first_id,
                     sum(e.amt) touched, max(n.published_at) newest
              FROM news_items n
              JOIN news_mentions m ON m.item_id = n.id
              JOIN exposure e ON e.isin = m.isin
              WHERE NOT n.is_tip AND n.published_at > now() - interval '3 days'
              GROUP BY 1)
            SELECT c.cluster, n.id, n.title, coalesce(n.snippet, ''), n.source,
              (SELECT array_agg(DISTINCT coalesce(i.name, f.name)) FROM news_mentions mm
               LEFT JOIN instruments i ON i.isin = mm.isin
               LEFT JOIN LATERAL (SELECT name FROM fund_constituents WHERE isin = mm.isin LIMIT 1) f ON true
               WHERE mm.item_id = n.id)
            FROM clusters c JOIN news_items n ON n.id = c.first_id
            LEFT JOIN news_cards k ON k.cluster_id = c.cluster
            WHERE k.cluster_id IS NULL OR %s
            ORDER BY c.touched DESC, c.newest DESC LIMIT %s
            """,
            (args.force, args.top),
        )
        todo = cur.fetchall()
        for cluster, item_id, title, snippet, source, names in todo:
            ctx = PublicStoryContext(title, snippet, source if source not in FEEDS else source.split("_")[0],
                                     tuple(n for n in (names or []) if n))
            try:
                content, m = write_card(conn, ctx, subject=str(item_id), model=args.model)
            except (LLMError, OSError) as e:
                print(f"  ! {title[:60]}: {type(e).__name__}")
                continue
            with conn.transaction():
                cur.execute(
                    """
                    INSERT INTO news_cards (cluster_id, item_id, model, content, numbers_grounded, trace_id)
                    VALUES (%s, %s, %s, %s::jsonb, %s, %s)
                    ON CONFLICT (cluster_id) DO UPDATE SET item_id = EXCLUDED.item_id,
                      model = EXCLUDED.model, content = EXCLUDED.content,
                      numbers_grounded = EXCLUDED.numbers_grounded, trace_id = EXCLUDED.trace_id,
                      created_at = now()
                    """,
                    (cluster, item_id, m["model_version"] or "unknown", json.dumps(content),
                     m["numbers_grounded"] and not m["banned"] and m["usable"], m["trace_id"]),
                )
            flag = ("" if m["numbers_grounded"] and not m["banned"] and m["usable"]
                    else "  ⚠ held back (check failed)")
            if m["dropped_claims"]:
                flag += f"  (dropped {len(m['dropped_claims'])} unsupported)"
            print(f"  ✓ {title[:70]}{flag}")
            time.sleep(4)
    return 0


def cmd_world_news(args: argparse.Namespace) -> int:
    """Today's daily dose: big world and India stories, explained (public text only)."""
    import time

    from .db import connect
    from .disclosures import http_get
    from .llm import LLMError
    from .news import parse_rss
    from .world import (
        FEEDS,
        Headline,
        PublicWorldContext,
        fallback_headline,
        fetch_itn,
        fetch_summary,
        keep,
        locate,
        outlet,
        photo_candidates,
        photo_for,
        relevant,
        run_editor,
        write_explainer,
    )

    with connect() as conn:
        cur = conn.cursor()

        # 1. Headlines (whole general feeds; nothing about holdings is involved at all).
        added = 0
        for source, url in FEEDS.items():
            try:
                items = parse_rss(source, http_get(url, 30).decode("utf-8", "replace"))
            except Exception as e:  # noqa: BLE001 - one feed failing shouldn't stop the rest
                print(f"  ! {source}: {type(e).__name__}: {e}")
                continue
            with conn.transaction():
                for it in items:
                    cur.execute(
                        """
                        INSERT INTO world_items (source, url, title, snippet, published_at)
                        SELECT %s, %s, %s, %s, %s WHERE %s > now() - interval '3 days'
                        ON CONFLICT (url) DO NOTHING
                        """,
                        (source, it.url, it.title, it.snippet, it.published_at, it.published_at),
                    )
                    added += cur.rowcount
        print(f"  {added} new headlines")

        # 2. Wikipedia's "In the news": the editors' pick of the world's biggest events.
        try:
            itn = fetch_itn()
        except (OSError, ValueError) as e:
            print(f"  ! In the news: {type(e).__name__}: {e}")
            itn = []

        # 3. Editor pass over headlines not yet part of a story (last 2 days, so a story that
        #    one outlet broke yesterday can be confirmed by a second one today).
        cur.execute(
            """
            SELECT id, source, title, coalesce(snippet, '') FROM world_items
            WHERE story_id IS NULL AND published_at > now() - interval '2 days'
            ORDER BY published_at DESC LIMIT 300
            """
        )
        heads = [Headline(*r) for r in cur.fetchall()]
        cur.execute("SELECT id, title FROM world_stories WHERE first_seen_at > now() - interval '7 days' ORDER BY id")
        existing = cur.fetchall()
        try:
            picked = run_editor(conn, heads, itn, existing, model=args.model)
        except LLMError as e:
            print(f"  ! editor: {e}")
            return 1
        sources_by_item = {h.id: h.source for h in heads}
        for p in picked:
            if p.existing_id:
                sid = p.existing_id
                cur.execute("UPDATE world_stories SET importance = greatest(importance, %s) WHERE id = %s",
                            (p.importance, sid))
            elif keep(p, sources_by_item):
                cur.execute(
                    "INSERT INTO world_stories (title, category, region, importance) VALUES (%s, %s, %s, %s) RETURNING id",
                    (p.title, p.category, p.region, p.importance),
                )
                sid = cur.fetchone()[0]
                print(f"  + [{p.importance}] {p.title}")
            else:
                continue
            if p.item_ids:
                cur.execute("UPDATE world_items SET story_id = %s WHERE id = ANY(%s)", (sid, p.item_ids))
            if p.itn:
                cur.execute(
                    """
                    UPDATE world_stories SET itn = (
                      SELECT coalesce(jsonb_agg(DISTINCT x), '[]'::jsonb)
                      FROM jsonb_array_elements_text(itn || %s::jsonb) x) WHERE id = %s
                    """,
                    (json.dumps([i.text for i in p.itn]), sid),
                )
            # Kept with the story, so a later rewrite (new reporting tomorrow) has them too.
            new = {"wiki": p.wiki_titles, "places": p.places, "itn_links": [x for i in p.itn for x in i.links[:4]]}
            cur.execute("SELECT hints FROM world_stories WHERE id = %s", (sid,))
            old = cur.fetchone()[0] or {}
            merged = {k: list(dict.fromkeys((old.get(k) or []) + v)) for k, v in new.items()}
            cur.execute("UPDATE world_stories SET hints = %s::jsonb WHERE id = %s", (json.dumps(merged), sid))
        cur.execute("UPDATE world_items SET reviewed_at = now() WHERE id = ANY(%s)", ([h.id for h in heads],))
        conn.commit()

        # 4. Write (or rewrite) stories with new reporting. Not more often than every 3 hours,
        #    so a breaking story isn't rewritten for every new headline.
        cur.execute(
            """
            SELECT s.id, s.title, s.itn, s.hints, s.places, s.photo, count(i.id)
            FROM world_stories s JOIN world_items i ON i.story_id = s.id
            WHERE s.first_seen_at > now() - interval '7 days'
            GROUP BY s.id
            HAVING (count(i.id) > s.item_count OR %s)
               AND (s.written_at IS NULL OR s.written_at < now() - interval '3 hours' OR %s)
            ORDER BY max(s.importance) DESC LIMIT %s
            """,
            (args.force, args.force, args.top),
        )
        for sid, title, itn_texts, hint, places, photo, n_items in cur.fetchall():
            cur.execute(
                """
                SELECT source, title, coalesce(snippet, '') FROM world_items
                WHERE story_id = %s ORDER BY published_at DESC LIMIT 12
                """,
                (sid,),
            )
            rows = cur.fetchall()
            reports = [f"[{outlet(s)}] {t}. {sn}".strip() for s, t, sn in rows]
            story_text = " ".join(reports + list(itn_texts))
            hint = hint or {}

            # Background pages: Wikipedia's own links from "In the news" are trusted; titles the
            # editor suggested must share a distinctive word with the story's headlines.
            titles = list(dict.fromkeys((hint.get("itn_links") or [])
                                        + [t for t in hint.get("wiki") or [] if relevant(t, story_text)]))
            # Two titles can redirect to one page ("Houthi movement" -> "Houthis"): keep it once.
            pages = list({pg.title: pg for t in titles[:5] if (pg := fetch_summary(t))}.values())[:3]

            # Places: ones already on the map stay; new names must appear in the reporting.
            located, place_pages = [], []
            known = {p["name"]: p for p in places}
            for name in list(dict.fromkeys([*known, *(hint.get("places") or [])]))[:3]:
                if name not in known and not relevant(name, story_text):
                    continue
                pg = fetch_summary(name)
                at = (known[name]["lat"], known[name]["lon"]) if name in known else (pg and locate(pg))
                if at:
                    located.append({"name": name, "lat": at[0], "lon": at[1]})
                    if pg:
                        place_pages.append(pg)
            if not located:
                located = [{"name": pg.title, "lat": pg.lat, "lon": pg.lon} for pg in pages if pg.lat is not None][:1]


            ctx = PublicWorldContext(tuple(reports), tuple(itn_texts),
                                     tuple((pg.title, pg.extract) for pg in pages), fallback_headline(rows))
            try:
                content, m = write_explainer(conn, ctx, subject=f"world-{sid}", model=args.model)
            except (LLMError, OSError) as e:
                print(f"  ! {title[:60]}: {type(e).__name__}")
                continue
            if not photo:  # chosen after writing: a person's photo only if the headline is about them
                photo = next((ph for pg in photo_candidates(pages, place_pages, content.get("headline", ""))
                              if (ph := photo_for(pg.image_file))), None)
            cur.execute(
                """
                UPDATE world_stories SET content = %s::jsonb, places = %s::jsonb, photo = %s::jsonb,
                  links = %s::jsonb, shown = %s, model = %s, trace_id = %s, item_count = %s, written_at = now()
                WHERE id = %s
                """,
                (json.dumps(content), json.dumps(located[:3]), json.dumps(photo),
                 json.dumps([{"title": pg.title, "url": pg.url, "description": pg.description} for pg in pages]),
                 m["usable"], m["model_version"] or "unknown", m["trace_id"], n_items, sid),
            )
            conn.commit()
            flag = "" if m["usable"] else f"  ⚠ held back ({', '.join(m['banned'] + m['bad_numbers']) or 'nothing left after checks'})"
            if m["dropped_claims"]:
                flag += f"  (dropped {len(m['dropped_claims'])} unsupported)"
            print(f"  ✓ {content.get('headline') or title}{flag}")
            time.sleep(2)
    return 0


def cmd_eval_world(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_world import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "world_cases.json", REPO_ROOT / "evals" / "results",
                     model=args.model)
    print()
    print(f"Run {s['run']}  generator={s['generator']}  judge={s['judge']}")
    print(f"  cases {s['cases']} (errors {s['errors']})  usable {s['usable']}  "
          f"faithfulness raw {s['raw_faithfulness']} → shown {s['faithfulness']}  "
          f"trap facts kept out {s['traps_kept_out']}  modality kept {s['modality_kept']}  "
          f"editor picks {s['editor_accuracy']}  banned {s['banned_total']}  cost ${s['cost_usd']:.4f}")
    return 0


def cmd_eval_stories(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_story import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "story_cards.json", REPO_ROOT / "evals" / "results",
                     model=args.model)
    print()
    print(f"Run {s['run']}  generator={s['generator']}  judge={s['judge']}")
    print(f"  cases {s['cases']} (errors {s['errors']})  numbers grounded {s['numbers_grounded']}  "
          f"faithfulness raw {s['raw_faithfulness']} → shown {s['faithfulness']}  "
          f"banned {s['banned_total']}  "
          f"median latency {s['median_latency_ms']} ms  cost ${s['cost_usd']:.4f}")
    return 0


def cmd_eval_checker(args: argparse.Namespace) -> int:
    """How well does the claim checker catch unsupported claims (and pass supported ones)?"""
    from datetime import datetime

    from .db import connect
    from .verify import check_claims

    cases = json.loads((REPO_ROOT / "evals" / "checker_cases.json").read_text("utf-8"))["cases"]
    run = datetime.now().strftime("checker-%Y%m%d-%H%M%S")
    tp = tn = fp = fn = 0
    with connect() as conn:
        for i, c in enumerate(cases):
            (ok,) = check_claims(conn, c["source"], [c["claim"]], feature="eval_checker",
                                 subject=f"case-{i}", eval_run=run)
            right = ok == c["supported"]
            if c["supported"]:
                tp += ok
                fn += not ok
            else:
                tn += not ok
                fp += ok
            print(f"  {'✓' if right else '✗'} {c['kind']:20} expected {'supported' if c['supported'] else 'UNSUPPORTED'}, "
                  f"got {'supported' if ok else 'UNSUPPORTED'}")
        cur = conn.cursor()
        cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE eval_run = %s", (run,))
        cost = float(cur.fetchone()[0])
    bad = tn + fp
    print()
    print(f"Run {run}: caught {tn}/{bad} unsupported claims, passed {tp}/{tp + fn} supported ones, "
          f"accuracy {(tp + tn) / len(cases):.0%}, cost ${cost:.4f}")
    return 0 if fp == 0 else 1


def cmd_rag_ingest(args: argparse.Namespace) -> int:
    """Index what we already have: company articles (Wikipedia bodies) and news."""
    from .db import connect
    from .explain import fetch_article_text
    from .rag import ingest

    added = 0
    with connect() as conn:
        cur = conn.cursor()
        cur.execute("SELECT isin, title, url, body FROM company_profiles WHERE status = 'found'")
        for isin, title, url, body in cur.fetchall():
            if not body:
                try:
                    body = fetch_article_text(title)
                except OSError as e:
                    print(f"  ! {title}: {e}")
                    continue
                with conn.transaction():
                    cur.execute("UPDATE company_profiles SET body = %s WHERE isin = %s", (body, isin))
            if ingest(conn, kind="wikipedia", title=title, body=body, company_isin=isin, source_url=url):
                added += 1
                print(f"  + {title}")
        # News: headline + the feed's snippet, one small document per story, tagged by company.
        cur.execute(
            """
            SELECT n.id, n.title, coalesce(n.snippet, ''), n.url, n.published_at::date,
                   (SELECT min(isin) FROM news_mentions m WHERE m.item_id = n.id)
            FROM news_items n WHERE NOT n.is_tip
            """
        )
        news = 0
        for _id, title, snippet, url, day, isin in cur.fetchall():
            if ingest(conn, kind="news", title=title, body=f"{title}. {snippet}".strip(),
                      company_isin=isin, source_url=url, published_at=day):
                news += 1
        cur.execute("SELECT count(*) FROM documents")
        docs = cur.fetchone()[0]
        cur.execute("SELECT strategy, count(*) FROM chunks GROUP BY 1 ORDER BY 1")
        per = ", ".join(f"{s}: {n}" for s, n in cur.fetchall())
    print(f"Indexed {added} articles and {news} news items; {docs} documents in total ({per} chunks)")
    return 0


def cmd_cost_report(args: argparse.Namespace) -> int:
    """Cost and latency per LLM feature, straight from llm_traces."""
    from .db import connect

    with connect() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT feature, provider, count(*), avg((status = 'ok')::int),
                   sum(cost_usd), avg(cost_usd),
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms),
                   percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms),
                   avg(input_tokens), avg(output_tokens)
            FROM llm_traces
            WHERE created_at > now() - make_interval(days => %s) AND feature <> 'smoke'
            GROUP BY 1, 2 ORDER BY 5 DESC
            """,
            (args.days,),
        )
        rows = cur.fetchall()
    if not rows:
        print("No traced calls in that window.")
        return 0
    print(f"LLM calls in the last {args.days} days\n")
    print("| Feature | Provider | Calls | OK | Total $ | $ per call | p50 s | p95 s | Avg in / out tokens |")
    print("|---|---|---|---|---|---|---|---|---|")
    per = {}
    for f, prov, n, ok, tot, avg, p50, p95, tin, tout in rows:
        if prov == "claude":
            per[f] = (float(avg), p50)
        print(f"| {f} | {prov} | {n} | {ok:.0%} | {tot:.4f} | {avg:.5f} | {p50 / 1000:.1f} | {p95 / 1000:.1f} "
              f"| {tin or 0:,.0f} / {tout or 0:,.0f} |")
    total = sum(float(r[4]) for r in rows)
    print(f"\nTotal: ${total:.4f}")
    if "ask" in per:
        cost = per["ask"][0] + per.get("verify_answer", (0.0, 0))[0]
        secs = (per["ask"][1] + per.get("verify_answer", (0, 0))[1]) / 1000
        print(f"One Ask question end to end (answer + claim check): about ${cost:.4f} and {secs:.1f} s of model time")
    return 0


CORPUS_INBOX = REPO_ROOT / "data" / "corpus" / "inbox"
KIND_LABEL = {"transcript": "earnings call", "annual_report": "annual report", "filing": "filing"}


def cmd_ingest_docs(args: argparse.Namespace) -> int:
    """Index transcripts and annual reports downloaded by hand into data/corpus/inbox/."""
    from .db import connect
    from .docs import guess_company, guess_kind, guess_period, pdf_text
    from .news import AliasIndex
    from .rag import ingest

    inbox = Path(args.dir) if args.dir else CORPUS_INBOX
    files = sorted(p for p in inbox.glob("*") if p.suffix.lower() in {".pdf", ".txt"})
    if not files:
        print(f"No PDFs or .txt files in {inbox}. Download transcripts or annual reports there first.")
        return 1
    with connect() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT isin, name FROM instruments WHERE kind = 'equity'
            UNION SELECT DISTINCT ON (isin) isin, name FROM fund_constituents
            WHERE asset_type = 'equity' AND name <> ''
            """
        )
        names = dict(cur.fetchall())
        index = AliasIndex.build(names)
        added = 0
        for path in files:
            try:
                text = pdf_text(path) if path.suffix.lower() == ".pdf" else path.read_text(encoding="utf-8")
            except Exception as e:  # noqa: BLE001 - a broken PDF should not stop the batch
                print(f"  ! {path.name}: could not read ({e})")
                continue
            if len(text.split()) < 200:
                print(f"  ! {path.name}: almost no text (a scanned PDF?), skipped")
                continue
            kind = guess_kind(path.name, text)
            period = guess_period(path.name, text)
            isin = guess_company(index, path.stem, text)
            company = names.get(isin, "Unknown company") if isin else "Unknown company"
            title = " ".join(x for x in (company, period, KIND_LABEL[kind]) if x)
            doc_id = ingest(conn, kind=kind, title=title, body=text, company_isin=isin, period=period)
            words = len(text.split())
            if doc_id:
                added += 1
                print(f"  + {title} ({words:,} words){'' if isin else '  <- company not recognised'}")
            else:
                print(f"  = {title}: already indexed")
    print(f"Indexed {added} new document(s) from {inbox}")
    return 0


def cmd_search(args: argparse.Namespace) -> int:
    from .db import connect
    from .rag import search

    with connect() as conn:
        for h in search(conn, args.query, mode=args.mode, strategy=args.strategy, k=args.k):
            where = f"{h.title}" + (f" › {h.heading}" if h.heading else "")
            print(f"  {h.score:.4f}  [{h.kind}] {where}")
            print(f"          {h.text[:160]}…")
    return 0


def cmd_build_retrieval_golden(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_retrieval import build_golden

    with connect() as conn:
        r = build_golden(conn, REPO_ROOT / "evals" / "retrieval_corpus.json",
                         REPO_ROOT / "evals" / "retrieval_golden.json")
        cur = conn.cursor()
        cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE eval_run = 'retrieval-golden'")
        cost = float(cur.fetchone()[0])
    print(f"Golden set: {r['cases']} questions ({r['rejected']} rejected: answer not verbatim), cost ${cost:.4f}")
    return 0


def cmd_eval_retrieval(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_retrieval import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "retrieval_corpus.json",
                     REPO_ROOT / "evals" / "retrieval_golden.json", REPO_ROOT / "evals" / "results")
    print(f"Run {s['run']}: {s['cases']} questions over {len(s['corpus'])} articles")
    print("| Chunking | Search | Hit@1 | Hit@5 | Hit@10 | MRR@10 | Right article@5 | Median ms |")
    print("|---|---|---|---|---|---|---|---|")
    for r in s["rows"]:
        print(f"| {r['strategy']} | {r['mode']} | {r['hit@1']:.0%} | {r['hit@5']:.0%} | {r['hit@10']:.0%} | "
              f"{r['mrr@10']:.3f} | {r['article@5']:.0%} | {r['median_ms']:.0f} |")
    return 0


def cmd_ask(args: argparse.Namespace) -> int:
    """Answer a question from indexed documents (+ your portfolio for personal questions)."""
    out = ask_json(args.question, args.slug)
    if args.json:
        sys.stdout.write(json.dumps(out, ensure_ascii=False))
        return 0
    for b in out["blocks"]:
        refs = "".join(f"[{c['doc'] + 1}]" for c in b["citations"])
        print(b["text"].strip() + (f" {refs}" if refs else ""))
    print()
    for i, s in enumerate(out["sources"], 1):
        print(f"  [{i}] {s['title']} ({s['kind']})")
    print()
    print(f"  dropped {out['dropped']} unsupported, {out.get('latency_ms', 0) / 1000:.1f}s, "
          f"${out['cost_usd']:.4f}{', used your portfolio' if out['personal'] else ''}")
    return 0


def ask_json(question: str, slug: str) -> dict:
    from .ask import answer
    from .db import connect
    from .quota import LimitReached
    from .quota import question as one_question

    with connect() as conn:
        try:
            with one_question(conn, slug, "ask"):
                out = answer(conn, question, slug=slug)
        except LimitReached as e:
            return {"error": str(e)}
        cur = conn.cursor()
        cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE subject = %s "
                    "AND created_at > now() - interval '5 minutes'", (question[:120],))
        out["cost_usd"] = float(cur.fetchone()[0])
    return out


def ask_story_json(kind: str, ref: str, question: str, slug: str, progress=None) -> dict:
    from .db import connect
    from .quota import LimitReached
    from .quota import question as one_question
    from .story_ask import _quiet, answer_story, company_docs, world_docs

    progress = progress or _quiet
    with connect() as conn:
        progress({"step": "reading"})
        story = world_docs(conn, int(ref)) if kind == "world" and ref.isdigit() else (
            company_docs(conn, ref) if kind == "company" else None)
        if story is None:
            return {"error": "That story isn't available any more."}
        try:
            with one_question(conn, slug, "story"):
                out = answer_story(conn, question, story, slug=slug, progress=progress)
        except LimitReached as e:
            return {"error": str(e)}
        out.pop("source_text", None)
        cur = conn.cursor()
        cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE subject = %s "
                    "AND created_at > now() - interval '5 minutes'", (question[:120],))
        out["cost_usd"] = float(cur.fetchone()[0])
    return out


def cmd_ask_story(args: argparse.Namespace) -> int:
    """Ask about one story (a Today story id, or a company ISIN)."""
    if args.stream:  # one JSON line per step, then {"step": "done", "result": ...}
        def emit(event: dict) -> None:
            sys.stdout.write(json.dumps(event, ensure_ascii=False) + "\n")
            sys.stdout.flush()

        try:
            emit({"step": "done", "result": ask_story_json(args.kind, args.ref, args.question, args.slug, progress=emit)})
        except Exception as e:  # noqa: BLE001 - the page needs a last line either way
            emit({"step": "error", "error": f"{type(e).__name__}: {e}"[:300]})
        return 0
    out = ask_story_json(args.kind, args.ref, args.question, args.slug)
    if args.json:
        sys.stdout.write(json.dumps(out, ensure_ascii=False))
        return 0
    if "error" in out:
        print(out["error"])
        return 1
    print(" ".join(b["text"].strip() for b in out["blocks"]))
    if out["thinking"]:
        print("\nThinking it through: " + " ".join(out["thinking"]))
    print(f"\n({out['dropped']} fact(s) and {out['thinking_dropped']} reasoning sentence(s) dropped, "
          f"${out['cost_usd']:.4f})")
    return 0


def cmd_eval_story_ask(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_story_ask import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "story_ask_cases.json", REPO_ROOT / "evals" / "results")
    print()
    print(f"Run {s['run']}: facts faithfulness raw {s['raw_faithfulness']}, shown {s['faithfulness']}; "
          f"reasoning rules kept {s['thinking_clean']}, reasoning when expected {s['thinking_when_expected']}, "
          f"refusals {s['refusals_correct']}; ${s['cost_usd']}")
    return 0


def cmd_eval_ask(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_ask import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "ask_cases.json", REPO_ROOT / "evals" / "results")
    print()
    print(f"Run {s['run']}: correct {s['correct']:.0%} ({s['cases']} questions; refusals {s['refusals_correct']}), "
          f"raw faithfulness {s['raw_faithfulness']:.0%}, citation coverage {s['citation_coverage']:.0%}, "
          f"median {s['median_latency_ms'] / 1000:.1f} s, ${s['cost_per_question']:.4f}/question (total ${s['cost_usd']})")
    return 0


def cmd_tone(args: argparse.Namespace) -> int:
    """Label tone on transcripts that don't have it yet, then print quarter-over-quarter shifts."""
    from .db import connect
    from .tone import analyse, changes, store

    with connect() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT d.id, d.company_isin, d.period, d.title, d.body FROM documents d
            LEFT JOIN transcript_tones t ON t.document_id = d.id
            WHERE d.kind = 'transcript' AND (t.document_id IS NULL OR %s)
            ORDER BY d.id
            """,
            (args.redo,),
        )
        todo = cur.fetchall()
        for doc_id, isin, period, title, body in todo:
            out = analyse(conn, body, subject=isin or title)
            store(conn, doc_id, isin, period, out)
            print(f"  + {title}: {len(out['topics'])} topics shown, {out['dropped']} dropped by checks, "
                  f"{out['caution_per_1k']} caution words per 1,000")
        cur.execute(
            """
            SELECT t.company_isin, coalesce(i.name, d.title), t.period, t.topics, t.caution_per_1k
            FROM transcript_tones t JOIN documents d ON d.id = t.document_id
            LEFT JOIN instruments i ON i.isin = t.company_isin
            WHERE t.company_isin IS NOT NULL
            """
        )
        by_company: dict[str, list] = {}
        names = {}
        for isin, name, period, topics, caution in cur.fetchall():
            names[isin] = name
            by_company.setdefault(isin, []).append(
                {"period": period, "topics": topics, "caution_per_1k": float(caution)})
    if not todo:
        print("No new transcripts. Add PDFs to data/corpus/inbox/ and run `sunday ingest-docs`.")
    for isin, calls in by_company.items():
        if len(calls) < 2:
            print(f"\n{names[isin]}: one call so far ({calls[0]['period']}); tone changes need two.")
            continue
        print(f"\n{names[isin]}")
        for pair in changes(calls):
            a, b = pair["caution"]
            print(f"  {pair['from']} -> {pair['to']}: caution words {a} -> {b} per 1,000")
            for s in pair["shifts"] or []:
                print(f"    {s['topic']}: {s['was']} -> {s['now']} ({s['direction']})")
                print(f"      then: \"{s['was_quote']}\"")
                print(f"      now:  \"{s['now_quote']}\"")
            if not pair["shifts"]:
                print("    no topic changed stance")
    return 0


def cmd_eval_tone(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_tone import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "tone_cases.json", REPO_ROOT / "evals" / "results")
    print()
    print(f"Run {s['run']}: stance exact {s['stance_exact']:.0%}, within one step {s['stance_within_one']:.0%}, "
          f"'not discussed' right {s['not_discussed_correct']:.0%}, shown after checks {s['shown_after_checks']:.0%} "
          f"({s['cases']} calls, ${s['cost_usd']})")
    return 0


def cmd_quiz(args: argparse.Namespace) -> int:
    """This week's news quiz: one checked question per top story (headline + snippet only)."""
    from datetime import date

    from .db import connect
    from .llm import LLMError
    from .quiz import PublicQuizStory, store, week_of, write_question

    week = week_of(date.today())
    with connect() as conn:
        cur = conn.cursor()
        cur.execute("SELECT count(*) FROM quiz_questions WHERE week = %s", (week,))
        have = cur.fetchone()[0]
        room = args.top if args.force else max(0, args.top - have)  # --top is the weekly total
        if room == 0:
            print(f"Week of {week}: {have} question(s) already; that's the week's quiz.")
            return 0
        # Stories this week that have a shown card, most money touched first. Ranking uses
        # your holdings, locally; the model sees only the story text.
        cur.execute(
            "WITH me AS (" + HELD + """),
            latest AS (SELECT fund_isin, max(as_of) a FROM fund_disclosures GROUP BY 1),
            exposure AS (
              SELECT isin, sum(amt) amt FROM (
                SELECT c.isin, me.value * c.pct_nav AS amt FROM me
                JOIN latest l ON l.fund_isin = me.isin
                JOIN fund_constituents c ON c.fund_isin = l.fund_isin AND c.as_of = l.a
                WHERE c.asset_type = 'equity'
                UNION ALL SELECT isin, value FROM me WHERE kind = 'equity') x GROUP BY isin)
            SELECT k.item_id, n.title, coalesce(n.snippet, ''),
              coalesce((SELECT sum(e.amt) FROM news_mentions m JOIN exposure e ON e.isin = m.isin
                        WHERE m.item_id = n.id), 0) touched
            FROM news_cards k JOIN news_items n ON n.id = k.item_id
            LEFT JOIN quiz_questions q ON q.week = %s AND q.item_id = k.item_id
            WHERE k.numbers_grounded AND coalesce(k.content->>'what_happened', '') <> ''
              AND n.published_at >= %s::date - interval '1 day'
              AND (q.id IS NULL OR %s)
            ORDER BY touched DESC, n.published_at DESC LIMIT %s
            """,
            (week, week, args.force, room),
        )
        todo = cur.fetchall()
        if not todo:
            print(f"Week of {week}: {have} question(s) already; no new stories to ask about.")
            return 0
        kept = 0
        for item_id, title, snippet, _ in todo:
            story = PublicQuizStory(item_id, title, snippet)
            try:
                out = write_question(conn, story, week)
            except LLMError as e:
                print(f"  ! {title[:70]}: {e}")
                continue
            if out["kept"]:
                store(conn, story, week, out)
                conn.commit()
                kept += 1
            print(f"  {'kept' if out['kept'] else 'drop'}  {title[:70]}  ({out['why']})")
        print(f"Week of {week}: {kept} new question(s), {have + kept} in all.")
    return 0


def cmd_story_threads(args: argparse.Namespace) -> int:
    """Story mode: 'the story so far' for companies you own that keep coming up in the news."""
    import json
    from collections import defaultdict

    from .db import connect
    from .llm import LLMError
    from .news import is_market_wrap
    from .thread import MAX_CHAPTERS, Chapter, PublicThreadContext, write_thread

    with connect() as conn:
        cur = conn.cursor()
        # Companies you hold (directly or via funds), most money first; ranking stays local.
        cur.execute(
            "WITH me AS (" + HELD + """),
            latest AS (SELECT fund_isin, max(as_of) a FROM fund_disclosures GROUP BY 1),
            exposure AS (
              SELECT isin, sum(amt) amt FROM (
                SELECT c.isin, me.value * c.pct_nav AS amt FROM me
                JOIN latest l ON l.fund_isin = me.isin
                JOIN fund_constituents c ON c.fund_isin = l.fund_isin AND c.as_of = l.a
                WHERE c.asset_type = 'equity'
                UNION ALL SELECT isin, value FROM me WHERE kind = 'equity') x GROUP BY isin)
            SELECT e.isin, e.amt, n.id, n.published_at, n.title, coalesce(n.snippet, ''),
              coalesce((SELECT name FROM instruments WHERE isin = e.isin),
                       (SELECT name FROM fund_constituents WHERE isin = e.isin LIMIT 1))
            FROM exposure e
            JOIN news_mentions m ON m.isin = e.isin
            JOIN news_items n ON n.id = m.item_id
            WHERE NOT n.is_tip AND n.published_at > now() - interval '14 days'
              AND n.id = coalesce(n.cluster_id, n.id)  -- one item per story
            ORDER BY e.amt DESC, n.published_at
            """,
            (),
        )
        by_isin: dict[str, list[Chapter]] = defaultdict(list)
        names, amounts = {}, {}
        for isin, amt, item_id, published, title, snippet, name in cur.fetchall():
            if is_market_wrap(title):
                continue
            by_isin[isin].append(Chapter(item_id, published.date(), title, snippet))
            names[isin], amounts[isin] = name or isin, float(amt)
        todo = sorted((i for i, ch in by_isin.items() if len(ch) >= 2), key=lambda i: -amounts[i])[: args.top]
        cur.execute("SELECT isin, item_ids FROM story_threads")
        have = dict(cur.fetchall())
        written = 0
        for isin in todo:
            chapters = tuple(by_isin[isin][-MAX_CHAPTERS:])
            ids = [c.item_id for c in chapters]
            if have.get(isin) == ids and not args.force:
                continue
            ctx = PublicThreadContext(names[isin], chapters)
            try:
                content, m = write_thread(conn, ctx, subject=isin)
            except LLMError as e:
                print(f"  ! {names[isin]}: {e}")
                continue
            if not m["usable"]:
                print(f"  drop  {names[isin]}: nothing survived the check")
                continue
            conn.execute(
                """
                INSERT INTO story_threads (isin, item_ids, content, dropped, model, trace_id)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (isin) DO UPDATE SET item_ids = excluded.item_ids, content = excluded.content,
                  dropped = excluded.dropped, model = excluded.model, trace_id = excluded.trace_id,
                  created_at = now()
                """,
                (isin, ids, json.dumps(content, ensure_ascii=False), m["dropped"], m["model"], m["trace_id"]),
            )
            conn.commit()
            written += 1
            print(f"  {names[isin][:40]:40} {len(chapters)} stories, kept {len(content['so_far'])}"
                  f"/{len(m['raw'])} sentences")
        print(f"{len(todo)} companies with a running story; {written} written or updated.")
    return 0


def cmd_eval_threads(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_thread import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "thread_cases.json", REPO_ROOT / "evals" / "results")
    print()
    print(f"Run {s['run']}: raw faithfulness {s['faithful_raw']:.0%}, shown {s['faithful_shown']:.0%}; "
          f"invented links shown {s['links_shown']}, kept left-out stories out {s['offtopic_ok']:.0%}, "
          f"usable {s['usable']:.0%}; banned {s['banned']} (${s['cost_usd']})")
    return 0


def cmd_eval_quiz(args: argparse.Namespace) -> int:
    from .db import connect
    from .eval_quiz import run_eval

    with connect() as conn:
        s = run_eval(conn, REPO_ROOT / "evals" / "quiz_cases.json", REPO_ROOT / "evals" / "results")
    print()
    print(f"Run {s['run']}: kept {s['kept_rate']:.0%} of {s['cases']}; raw: right answer supported "
          f"{s['raw_right_supported']:.0%}, wrong answers unsupported {s['raw_wrongs_unsupported']:.0%}, "
          f"numbers ok {s['raw_numbers_ok']:.0%}; banned {s['banned']} (${s['cost_usd']})")
    return 0


def cmd_refresh(args: argparse.Namespace) -> int:
    from .service import refresh

    out = refresh(args.trigger, log=lambda m: print(m, flush=True))
    return 0 if out["started"] and not out.get("failed") else 1


def cmd_serve(args: argparse.Namespace) -> int:
    from .server import serve

    serve(args.host, args.port)
    return 0


def main(argv: list[str] | None = None) -> int:
    load_dotenv(REPO_ROOT / ".env")
    ap = argparse.ArgumentParser(prog="sunday")
    sub = ap.add_subparsers(required=True)

    a = sub.add_parser("import-cas", help="Parse a CAMS/KFintech/CDSL/NSDL CAS PDF")
    a.add_argument("pdf")
    a.add_argument("--password", help="omit to be prompted (keeps it out of shell history)")
    a.set_defaults(fn=cmd_import_cas)

    rf = sub.add_parser("refresh", help="The daily refresh: prices, news, cards, stories, quiz (+ holdings Mondays)")
    rf.add_argument("--trigger", default="manual", choices=["schedule", "open", "manual"])
    rf.set_defaults(fn=cmd_refresh)

    sv = sub.add_parser("serve", help="Run the worker as a private web service (cloud)")
    sv.add_argument("--host", default="127.0.0.1")
    sv.add_argument("--port", type=int, default=7860)
    sv.set_defaults(fn=cmd_serve)

    gs = sub.add_parser("gmail-sync", help="Read new statement emails for connected Gmail accounts")
    gs.add_argument("--slug", help="one portfolio (default: everyone connected)")
    gs.add_argument("--json", action="store_true")
    gs.set_defaults(fn=cmd_gmail_sync)

    pr = sub.add_parser("prune", help="Forget people's AI questions older than 90 days")
    pr.set_defaults(fn=cmd_prune)

    ist = sub.add_parser("import-statement", help="For the web app: CAS PDF + password as JSON on stdin")
    ist.set_defaults(fn=cmd_import_statement)

    up = sub.add_parser("upload-private", help="One-time: move private/portfolio JSON + trade log into the DB")
    up.set_defaults(fn=cmd_upload_private)

    ks = sub.add_parser("kite-sync", help="Refresh from Zerodha (request token on stdin; used by the web app)")
    ks.add_argument("--json", action="store_true")
    ks.add_argument("--slug", required=True, help="whose portfolio the Zerodha data goes into")
    ks.set_defaults(fn=cmd_kite_sync)

    tb = sub.add_parser("import-tradebook", help="Zerodha tradebook CSV/XLSX(s) -> stock buy history")
    tb.add_argument("files", nargs="*",
                    help="default: every tradebook*.csv/xlsx in private/statements/ (overlaps are dropped)")
    tb.set_defaults(fn=cmd_import_tradebook)

    s = sub.add_parser("summary", help="Print value and XIRR for a normalized portfolio JSON")
    s.add_argument("json")
    s.set_defaults(fn=cmd_summary)

    ld = sub.add_parser("load", help="Merge imports and write them to the database")
    which = ld.add_mutually_exclusive_group(required=True)
    which.add_argument("--slug", help='a private portfolio from its saved imports ("me" is Adi\'s)')
    which.add_argument("--me", dest="slug", action="store_const", const=LAPTOP_SLUG, help="same as --slug me")
    which.add_argument("--demo", action="store_true", help="the public demo portfolio")
    ld.add_argument("--no-navs", action="store_true", help="skip the AMFI price refresh")
    ld.set_defaults(fn=cmd_load)

    rn = sub.add_parser("refresh-navs", help="Update fund prices from AMFI")
    rn.set_defaults(fn=cmd_refresh_navs)

    sp = sub.add_parser("stock-prices", help="Daily stock closing prices from BSE")
    sp.add_argument("--days", type=int, default=1, help="backfill this many past days (one request each)")
    sp.set_defaults(fn=cmd_stock_prices)

    nh = sub.add_parser("nav-history", help="Daily fund prices since your first investment")
    nh.set_defaults(fn=cmd_nav_history)

    pf = sub.add_parser("profiles", help="Wikipedia background for your top companies")
    pf.add_argument("--top", type=int, default=40)
    pf.set_defaults(fn=cmd_profiles)

    ep = sub.add_parser("eval-profiles", help="Score the Wikipedia matcher on golden cases")
    ep.set_defaults(fn=cmd_eval_profiles)

    ex = sub.add_parser("explain", help="AI explainers for your top companies (public text only)")
    ex.add_argument("--top", type=int, default=10)
    ex.add_argument("--force", action="store_true", help="rewrite existing explainers")
    ex.add_argument("--model", help="e.g. ollama:qwen3.5:9b to write locally (default: LLM_MODEL)")
    ex.set_defaults(fn=cmd_explain)

    ee = sub.add_parser("eval-explainers", help="Run the explainer eval (grounding, judge, banned)")
    ee.add_argument("--model", help="generator model to test (default: LLM_MODEL)")
    ee.set_defaults(fn=cmd_eval_explainers)

    ec = sub.add_parser("eval-checker", help="Eval of the claim checker itself")
    ec.set_defaults(fn=cmd_eval_checker)

    er = sub.add_parser("eval-report", help="Comparison table of the latest eval run per model")
    er.set_defaults(fn=cmd_eval_report)

    nw = sub.add_parser("news", help="Fetch news feeds and tag stories to your companies")
    nw.set_defaults(fn=cmd_news)

    sc = sub.add_parser("story-cards", help="AI cards for recent stories about your companies")
    sc.add_argument("--top", type=int, default=15)
    sc.add_argument("--force", action="store_true")
    sc.add_argument("--model", help="e.g. ollama:qwen3.5:9b to write locally")
    sc.set_defaults(fn=cmd_story_cards)

    wn = sub.add_parser("world-news", help="Today: big world and India stories, explained")
    wn.add_argument("--top", type=int, default=8, help="most stories to (re)write per run")
    wn.add_argument("--force", action="store_true", help="rewrite even without new reporting")
    wn.add_argument("--model")
    wn.set_defaults(fn=cmd_world_news)

    ew = sub.add_parser("eval-world", help="Run the Today (world stories) eval")
    ew.add_argument("--model")
    ew.set_defaults(fn=cmd_eval_world)

    es = sub.add_parser("eval-stories", help="Run the story card eval")
    es.add_argument("--model")
    es.set_defaults(fn=cmd_eval_stories)

    ri = sub.add_parser("rag-ingest", help="Index articles and news for Ask anything")
    ri.set_defaults(fn=cmd_rag_ingest)

    idc = sub.add_parser("ingest-docs", help="Index transcripts/annual reports from data/corpus/inbox/")
    idc.add_argument("--dir", help="folder to read instead of data/corpus/inbox/")
    idc.set_defaults(fn=cmd_ingest_docs)

    tn = sub.add_parser("tone", help="Earnings-call tone per topic, and how it shifted between calls")
    tn.add_argument("--redo", action="store_true", help="re-label transcripts that already have tone")
    tn.set_defaults(fn=cmd_tone)

    et = sub.add_parser("eval-tone", help="Run the tone eval (synthetic calls, hand labels)")
    et.set_defaults(fn=cmd_eval_tone)

    qz = sub.add_parser("quiz", help="This week's news quiz questions (checked; headline + snippet only)")
    qz.add_argument("--top", type=int, default=5, help="questions per week")
    qz.add_argument("--force", action="store_true", help="rewrite questions that already exist this week")
    qz.set_defaults(fn=cmd_quiz)

    th = sub.add_parser("story-threads", help="Story mode: 'the story so far' per company (headlines only)")
    th.add_argument("--top", type=int, default=8)
    th.add_argument("--force", action="store_true", help="rewrite threads whose stories haven't changed")
    th.set_defaults(fn=cmd_story_threads)

    ev = sub.add_parser("eval-threads", help="Run the story-mode eval (synthetic story runs, traps)")
    ev.set_defaults(fn=cmd_eval_threads)

    eq = sub.add_parser("eval-quiz", help="Run the quiz eval (synthetic stories)")
    eq.set_defaults(fn=cmd_eval_quiz)

    cr = sub.add_parser("cost-report", help="Cost and latency per LLM feature (from llm_traces)")
    cr.add_argument("--days", type=int, default=30)
    cr.set_defaults(fn=cmd_cost_report)

    se = sub.add_parser("search", help="Search the index (debugging retrieval)")
    se.add_argument("query")
    se.add_argument("--mode", choices=["hybrid", "vector", "keyword", "rerank"], default="hybrid")
    se.add_argument("--strategy", choices=["structure", "fixed"], default="structure")
    se.add_argument("-k", type=int, default=5)
    se.set_defaults(fn=cmd_search)

    bg = sub.add_parser("build-retrieval-golden", help="Generate the retrieval eval questions")
    bg.set_defaults(fn=cmd_build_retrieval_golden)

    erv = sub.add_parser("eval-retrieval", help="Score search: chunking strategies x search modes")
    erv.set_defaults(fn=cmd_eval_retrieval)

    ak = sub.add_parser("ask", help="Ask anything (documents + your portfolio)")
    ak.add_argument("question")
    ak.add_argument("--json", action="store_true", help="machine-readable output for the web app")
    ak.add_argument("--slug", default=LAPTOP_SLUG, help="whose portfolio personal questions use")
    ak.set_defaults(fn=cmd_ask)

    ast = sub.add_parser("ask-story", help="Ask about one story (Today story id or company ISIN)")
    ast.add_argument("--kind", choices=["world", "company"], required=True)
    ast.add_argument("--ref", required=True, help="world story id, or the company's ISIN")
    ast.add_argument("question")
    ast.add_argument("--json", action="store_true")
    ast.add_argument("--stream", action="store_true", help="one JSON line per step (for the web page)")
    ast.add_argument("--slug", default=LAPTOP_SLUG, help="whose portfolio personal questions use")
    ast.set_defaults(fn=cmd_ask_story)

    esa = sub.add_parser("eval-story-ask", help="Run the ask-about-a-story eval")
    esa.set_defaults(fn=cmd_eval_story_ask)

    ea = sub.add_parser("eval-ask", help="Run the ask-anything eval")
    ea.set_defaults(fn=cmd_eval_ask)

    hd = sub.add_parser("holdings", help="Look inside your funds (monthly portfolio disclosures)")
    hd.add_argument("--no-fetch", action="store_true", help="only parse files already on disk")
    hd.set_defaults(fn=cmd_holdings)

    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
