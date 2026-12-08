"""Command line entry point.

    sunday import-cas private/statements/cams.pdf          # prompts for the PDF password
    sunday summary private/portfolio/cams-2026-11-30.json
    sunday summary ../../data/demo/portfolio.json
    sunday load --me          # merge the latest import per source into the "me" portfolio
    sunday load --demo        # load the public demo portfolio
    sunday refresh-navs       # pull today's fund prices from AMFI
    sunday holdings           # look inside your funds (monthly portfolio disclosures)
    sunday nav-history        # daily prices for what-ifs (your funds, twins, yardsticks)
"""

from __future__ import annotations

import argparse
import getpass
import json
import sys
from datetime import date
from pathlib import Path

from dotenv import load_dotenv

from .analytics import Return, holding_return, invested, portfolio_return
from .models import Portfolio

REPO_ROOT = Path(__file__).resolve().parents[4]
PRIVATE_DIR = REPO_ROOT / "private" / "portfolio"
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
    print(
        f"Imported {len(portfolio.funds)} funds, {len(portfolio.equities)} stocks "
        f"(₹{portfolio.total_value:,.0f}) -> {out.relative_to(REPO_ROOT)}"
    )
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


def latest_private_imports() -> list[Path]:
    """Newest JSON per source (files are named <source>-<as_of>.json)."""
    newest: dict[str, Path] = {}
    for f in sorted(PRIVATE_DIR.glob("*.json")):
        source = f.stem.rsplit("-", 3)[0]
        newest[source] = f  # sorted by name, so later dates win
    return list(newest.values())


def cmd_load(args: argparse.Namespace) -> int:
    from .db import connect, load_portfolio
    from .merge import merge
    from .nav import refresh_navs

    if args.demo:
        files, slug, name = [DEMO_FILE], "demo", "Demo portfolio"
    else:
        files, slug, name = latest_private_imports(), "me", "My portfolio"
        if not files:
            print(f"No imports in {PRIVATE_DIR}. Run `sunday import-cas` first.", file=sys.stderr)
            return 1
    parts = [Portfolio.model_validate_json(f.read_text(encoding="utf-8")) for f in files]
    p = merge(parts)
    with connect() as conn:
        load_portfolio(conn, p, slug, name)
        print(
            f"Loaded '{slug}' from {', '.join(f.name for f in files)}: "
            f"{len(p.funds)} funds, {len(p.equities)} stocks"
        )
        if args.demo and DEMO_DISCLOSURES.exists():
            load_demo_disclosures(conn)
        if args.demo:
            load_demo_prices(conn, p)
        if not args.no_navs:
            n = refresh_navs(conn)
            print(f"Updated {n} fund prices from AMFI")
    return 0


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
                content, m = explain(conn, ctx, subject=isin)
            except (LLMError, OSError) as e:  # OSError: timeouts and network errors
                print(f"  ! {title}: {type(e).__name__}: {e}")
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
            print(f"  ✓ {title}: grounded {m['grounded_rate']:.0%} of {m['evidence_checked']} quotes, "
                  f"{m['latency_ms'] / 1000:.1f}s{flag}")
            time.sleep(4)  # stay well inside the free tier's per-minute limit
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
          f"faithfulness {s['faithfulness']}  "
          f"banned {s['banned_total']}  median latency {s['median_latency_ms']} ms  cost $0")
    return 0


def main(argv: list[str] | None = None) -> int:
    load_dotenv(REPO_ROOT / ".env")
    ap = argparse.ArgumentParser(prog="sunday")
    sub = ap.add_subparsers(required=True)

    a = sub.add_parser("import-cas", help="Parse a CAMS/KFintech/CDSL/NSDL CAS PDF")
    a.add_argument("pdf")
    a.add_argument("--password", help="omit to be prompted (keeps it out of shell history)")
    a.set_defaults(fn=cmd_import_cas)

    s = sub.add_parser("summary", help="Print value and XIRR for a normalized portfolio JSON")
    s.add_argument("json")
    s.set_defaults(fn=cmd_summary)

    ld = sub.add_parser("load", help="Merge imports and write them to the database")
    which = ld.add_mutually_exclusive_group(required=True)
    which.add_argument("--me", action="store_true", help="your private imports")
    which.add_argument("--demo", action="store_true", help="the public demo portfolio")
    ld.add_argument("--no-navs", action="store_true", help="skip the AMFI price refresh")
    ld.set_defaults(fn=cmd_load)

    rn = sub.add_parser("refresh-navs", help="Update fund prices from AMFI")
    rn.set_defaults(fn=cmd_refresh_navs)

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
    ex.set_defaults(fn=cmd_explain)

    ee = sub.add_parser("eval-explainers", help="Run the explainer eval (grounding, judge, banned)")
    ee.add_argument("--model", help="generator model to test (default: LLM_MODEL)")
    ee.set_defaults(fn=cmd_eval_explainers)

    hd = sub.add_parser("holdings", help="Look inside your funds (monthly portfolio disclosures)")
    hd.add_argument("--no-fetch", action="store_true", help="only parse files already on disk")
    hd.set_defaults(fn=cmd_holdings)

    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
