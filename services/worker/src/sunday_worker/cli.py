"""Command line entry point.

    sunday import-cas private/statements/cams.pdf          # prompts for the PDF password
    sunday summary private/portfolio/cams-2026-11-30.json
    sunday summary ../../data/demo/portfolio.json
    sunday load --me          # merge the latest import per source into the "me" portfolio
    sunday load --demo        # load the public demo portfolio
    sunday refresh-navs       # pull today's fund prices from AMFI
"""

from __future__ import annotations

import argparse
import getpass
import sys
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
        if not args.no_navs:
            n = refresh_navs(conn)
            print(f"Updated {n} fund prices from AMFI")
    return 0


def cmd_refresh_navs(args: argparse.Namespace) -> int:
    from .db import connect
    from .nav import refresh_navs

    with connect() as conn:
        print(f"Updated {refresh_navs(conn)} fund prices from AMFI")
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

    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
