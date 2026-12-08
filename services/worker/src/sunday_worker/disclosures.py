"""Mutual fund monthly portfolio disclosures: parse, match to held funds, store.

SEBI requires every fund house to publish each scheme's full portfolio monthly.
Most use the same layout (one sheet per scheme):

    <scheme name>
    Monthly Portfolio Statement as on October 31, 2026
    ISIN | Name of the Instrument | Industry / Rating | Quantity | Market Value (Rs. lakh) | % to NAV
    ...section labels ("Equity & Equity related", "Money Market Instruments"), data rows,
    Subtotal / Total rows, cash lines without ISINs, GRAND TOTAL

So one header-driven parser handles most fund houses; per-AMC code only fetches files.
"""

from __future__ import annotations

import io
import re
import time
import urllib.error
import urllib.request
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from dateutil import parser as dateparser

# Any country: some Indian funds hold US stocks (e.g. US02079K3059) alongside Indian ones.
ISIN_RE = re.compile(r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$")
_PCT_HDR = re.compile(r"%\s*(to|of)\s*(nav|net\s*assets)", re.IGNORECASE)
_ASOF_RE = re.compile(r"as\s+on\s+([A-Za-z]+\s*\d{1,2},?\s*\d{4}|\d{1,2}[-/ ][A-Za-z]+[-/ ]\d{2,4})", re.IGNORECASE)
_STOP_RE = re.compile(r"^\s*grand\s*total", re.IGNORECASE)

USER_AGENT = "sunday-portfolio/0.1 (personal research tool)"


@dataclass
class Constituent:
    isin: str
    name: str
    industry: str | None
    asset_type: str  # equity | debt | other
    pct_nav: float  # 0..1
    market_value_lakh: float | None


@dataclass
class SchemePortfolio:
    scheme_title: str
    as_of: date | None
    constituents: list[Constituent] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def covered_pct(self) -> float:
        return sum(c.pct_nav for c in self.constituents)


# ---------------------------------------------------------------- parsing


def _num(v) -> float | None:
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip()
    if not s or s.upper() in {"NIL", "-", "NA", "N.A."}:
        return None
    pct = s.endswith("%")
    s = s.replace("$", "").replace("%", "").replace(",", "").strip()
    try:
        x = float(s)
    except ValueError:
        return None
    return x / 100 if pct else x


def _text(v) -> str:
    return re.sub(r"\s+", " ", str(v)).strip() if v is not None else ""


def _cell(row: tuple, j: int | None):
    return row[j] if j is not None and j < len(row) else None


_OTHER_LABEL = re.compile(
    r"arbitrage|reit|invit|^others?$|mutual fund|repo|treps|cash|margin|net (current|receivable)",
    re.IGNORECASE,
)


def _classify(label: str) -> str | None:
    """Asset type a section label announces, or None for qualifiers ("Listed", "(b) Unlisted")."""
    s = label.lower()
    if _OTHER_LABEL.search(s):
        return "other"
    if "equity" in s or "share" in s:
        return "equity"
    if any(k in s for k in ("debt", "money market", "bond", "debenture", "certificate",
                            "commercial paper", "treasury", "t-bill", "government", "securit",
                            "sovereign", "gilt")):
        return "debt"
    return None


def parse_sheet(rows: list[tuple]) -> SchemePortfolio | None:
    """Parse one sheet. Returns None when the sheet isn't a scheme portfolio (index, notes)."""
    header_i = cols = None
    for i, r in enumerate(rows[:40]):
        cells = [_text(c) for c in r]
        isin_c = next((j for j, c in enumerate(cells)
                       if re.fullmatch(r"ISIN(\s*(code|no\.?|number))?", c, re.IGNORECASE)), None)
        pct_c = next((j for j, c in enumerate(cells) if _PCT_HDR.search(c)), None)
        if isin_c is not None and pct_c is not None:
            name_c = next((j for j, c in enumerate(cells) if re.search(r"name", c, re.IGNORECASE)), isin_c + 1)
            ind_c = next((j for j, c in enumerate(cells) if re.search(r"industry|rating", c, re.IGNORECASE)), None)
            mv_c = next((j for j, c in enumerate(cells) if re.search(r"market|fair value", c, re.IGNORECASE)), None)
            header_i, cols = i, (isin_c, name_c, ind_c, mv_c, pct_c)
            break
    if header_i is None:
        return None

    above = [_text(c) for r in rows[:header_i] for c in r if c is not None]
    title = max((t for t in above if re.search(r"fund|scheme|etf|plan", t, re.IGNORECASE)
                 and not re.search(r"portfolio statement", t, re.IGNORECASE)), key=len, default="")
    title = re.sub(r"\s*\(.*$", "", title).strip()
    title = re.sub(r"^portfolio\s+of\s+", "", title, flags=re.IGNORECASE)
    title = re.sub(r"\s+as\s+on\s+.*$", "", title, flags=re.IGNORECASE)
    as_of = None
    for t in above:
        m = _ASOF_RE.search(t)
        if m:
            try:
                as_of = dateparser.parse(m.group(1).replace(",", ", "), dayfirst=True).date()
            except (ValueError, OverflowError):
                pass
            break

    isin_c, name_c, ind_c, mv_c, pct_c = cols
    sp = SchemePortfolio(scheme_title=title, as_of=as_of)
    asset_type = "other"
    by_isin: dict[str, Constituent] = {}
    raw_pcts: list[float] = []

    for r in rows[header_i + 1:]:
        isin = _text(_cell(r, isin_c)).upper()
        name = _text(_cell(r, name_c)).rstrip("*#$ ")  # footnote markers
        if not name and ISIN_RE.match(isin):
            # Merged header cells (Kotak): the name sits a column or two right of its header.
            # Take the nearest real text to the left of the ISIN.
            for j in range(isin_c - 1, -1, -1):
                t = _text(_cell(r, j))
                if t and _num(t) is None:
                    name = t.rstrip("*#$ ")
                    break
        if _STOP_RE.match(name):
            break
        if not ISIN_RE.match(isin):
            # Section label: the first text in the row, with no numbers alongside it.
            label = next((_text(c) for c in r if isinstance(c, str) and _text(c)), "")
            if label and _num(_cell(r, pct_c)) is None and _num(_cell(r, mv_c)) is None \
                    and not re.match(r"^(sub)?\s*total", label, re.IGNORECASE):
                asset_type = _classify(label) or asset_type
            continue
        pct = _num(_cell(r, pct_c)) or 0.0
        raw_pcts.append(pct)
        c = by_isin.get(isin)
        if c:  # same security listed twice (e.g. partly paid): merge
            c.pct_nav += pct
            c.market_value_lakh = (c.market_value_lakh or 0) + (_num(_cell(r, mv_c)) or 0)
        else:
            by_isin[isin] = Constituent(
                isin=isin,
                name=name,
                industry=_text(_cell(r, ind_c)).rstrip("*#$ ") or None,
                asset_type=asset_type,
                pct_nav=pct,
                market_value_lakh=_num(_cell(r, mv_c)),
            )

    if not by_isin:
        return None
    # Some fund houses write 7.08 for 7.08%, others 0.0708. Normalise to fractions.
    if sum(raw_pcts) > 1.5:
        for c in by_isin.values():
            c.pct_nav /= 100
    sp.constituents = sorted(by_isin.values(), key=lambda c: -c.pct_nav)
    if not 0.3 <= sp.covered_pct <= 1.05:
        sp.warnings.append(f"{title}: holdings add up to {sp.covered_pct:.1%} of NAV")
    return sp


def _iter_sheets(data: bytes) -> Iterable[list[tuple]]:
    if data[:2] == b"PK":  # xlsx (often served with a .xls name)
        import openpyxl

        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        for ws in wb.worksheets:
            yield list(ws.iter_rows(values_only=True))
        wb.close()
    else:  # genuine legacy .xls
        import xlrd

        book = xlrd.open_workbook(file_contents=data)
        for sh in book.sheets():
            yield [tuple(sh.row_values(i)) for i in range(sh.nrows)]


def parse_workbook(data: bytes) -> list[SchemePortfolio]:
    return [sp for rows in _iter_sheets(data) if (sp := parse_sheet(rows))]


# ---------------------------------------------------------------- matching


def norm_scheme(name: str) -> str:
    s = name.lower()
    s = re.sub(r"\(.*?\)", " ", s)
    s = re.sub(r"\b(direct|regular)\s*plan.*$", " ", s)
    s = s.replace("&", " and ")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\b(formerly|erstwhile)\b.*$", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def match_schemes(
    portfolios: list[SchemePortfolio], held: dict[str, str]
) -> dict[str, SchemePortfolio]:
    """Map held fund ISIN -> disclosed portfolio, by normalised scheme name.

    `held` is {fund_isin: scheme name as AMFI spells it}.
    """
    by_name = {norm_scheme(p.scheme_title): p for p in portfolios if p.scheme_title}
    out: dict[str, SchemePortfolio] = {}
    for fund_isin, name in held.items():
        key = norm_scheme(name)
        if key in by_name:
            out[fund_isin] = by_name[key]
    return out


# ---------------------------------------------------------------- fetching


def http_get(url: str, timeout: int = 120) -> bytes:
    """GET with an honest User-Agent. Retries twice: on 429 (rate limited) it waits as asked,
    on timeouts and dropped connections it waits a few seconds."""
    for attempt in range(3):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:  # subclass of URLError: must come first
            if e.code != 429 or attempt == 2:
                raise
            wait = e.headers.get("Retry-After", "")
            time.sleep(min(int(wait) if wait.isdigit() else 10 * (attempt + 1), 60))
        except (TimeoutError, urllib.error.URLError):
            if attempt == 2:
                raise
            time.sleep(5)
    raise RuntimeError("unreachable")


NIPPON_LISTING = (
    "https://mf.nipponindiaim.com/investor-service/downloads/"
    "factsheet-portfolio-and-other-disclosures"
)


def fetch_nippon_latest(held: list[str]) -> list[tuple[str, bytes]]:
    """One workbook covers every Nippon scheme; the listing is newest first."""
    html = http_get(NIPPON_LISTING).decode("utf-8", errors="ignore")
    links = re.findall(r'href="([^"]*MONTHLY-PORTFOLIO-[^"]+\.xlsx?)"', html, re.IGNORECASE)
    if not links:
        raise RuntimeError("no monthly portfolio link found on the listing page")
    url = links[0] if links[0].startswith("http") else "https://mf.nipponindiaim.com" + links[0]
    return [(url.rsplit("/", 1)[-1], http_get(url))]


PPFAS_LISTING = "https://amc.ppfas.com/downloads/portfolio-disclosure/"
_MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august",
     "september", "october", "november", "december"], 1)}
_PPFAS_FILE = re.compile(
    r"/downloads/portfolio-disclosure/[^\"' >]+?_([A-Za-z]+)_(\d{1,2})_(\d{4})\.xlsx?", re.IGNORECASE
)


def fetch_ppfas_latest(held: list[str]) -> list[tuple[str, bytes]]:
    """PPFAS publishes one small file per scheme per month (..._October_31_2026.xlsx).

    Download every scheme's file for the newest month; the name matcher then picks
    the ones we hold. No per-scheme codes to maintain.
    """
    html = http_get(PPFAS_LISTING).decode("utf-8", errors="ignore")
    dated = {
        m.group(0): (int(m.group(3)), _MONTHS.get(m.group(1).lower(), 0), int(m.group(2)))
        for m in _PPFAS_FILE.finditer(html)
    }
    if not dated:
        raise RuntimeError("no monthly portfolio files on the listing page")
    newest = max(dated.values())
    return [
        (link.rsplit("/", 1)[-1], http_get("https://amc.ppfas.com" + link))
        for link, d in sorted(dated.items())
        if d == newest
    ]


INVESCO_API = "https://invescomutualfund.com/api/CompleteMonthlyHoldings"
_MONTH_FIELDS = ["JanUrl", "FebUrl", "MarUrl", "AprUrl", "MayUrl", "JunUrl", "JulUrl",
                 "AugUrl", "SepUrl", "OctUrl", "NovUrl", "DecUrl"]


def fetch_invesco_latest(held: list[str]) -> list[tuple[str, bytes]]:
    """Invesco exposes a small JSON API listing one file URL per scheme per month."""
    import json

    year = date.today().year
    out = []
    for name in held:
        key = norm_scheme(name)
        for y in (year, year - 1):  # in January the newest file is last year's December
            for cls in ("equity", "index-funds", "hybrid", "fixed-income"):
                rows = json.loads(http_get(f"{INVESCO_API}?year={y}&classification={cls}", 60))
                row = next((r for r in rows if norm_scheme(str(r.get("Name", ""))) == key), None)
                if not row:
                    continue
                months = [(i, row.get(f)) for i, f in enumerate(_MONTH_FIELDS, 1) if row.get(f)]
                if months:
                    m, url = months[-1]
                    slug = re.sub(r"[^a-z0-9]+", "-", key).strip("-")
                    out.append((f"invesco-{slug}-{y}-{m:02d}.xlsx", http_get(url)))
                    break
            else:
                continue
            break
    return out


@dataclass(frozen=True)
class AmcSource:
    key: str
    match: str  # substring of AMFI's fund house name
    page: str  # where a human finds the monthly portfolio file
    # callable(held scheme names) -> [(filename, bytes)], only for sites that accept scripts.
    # HDFC answers scripts with 403 and Kotak with a CAPTCHA: those stay manual.
    fetch: object | None = None


AMC_SOURCES = [
    AmcSource("nippon", "nippon", NIPPON_LISTING, fetch_nippon_latest),
    AmcSource("ppfas", "ppfas", PPFAS_LISTING, fetch_ppfas_latest),
    AmcSource("invesco", "invesco", "https://invescomutualfund.com/literature-and-form?tab=Complete",
              fetch_invesco_latest),
    AmcSource("kotak", "kotak", "https://www.kotakmf.com (search the site for 'monthly portfolio')"),
    AmcSource("hdfc", "hdfc", "https://www.hdfcfund.com (search the site for 'monthly portfolio')"),
]


def source_for(amc: str | None) -> AmcSource | None:
    a = (amc or "").lower()
    return next((s for s in AMC_SOURCES if s.match in a), None)


def load_files(folder: Path) -> list[tuple[str, bytes]]:
    return [(p.name, p.read_bytes()) for p in sorted(folder.glob("*"))
            if p.suffix.lower() in {".xls", ".xlsx"}]


# ---------------------------------------------------------------- storage


def store_disclosure(conn, fund_isin: str, sp: SchemePortfolio, source: str) -> None:
    """Replace this fund's portfolio for sp.as_of."""
    cur = conn.cursor()
    cur.execute("DELETE FROM fund_constituents WHERE fund_isin = %s AND as_of = %s",
                (fund_isin, sp.as_of))
    cur.execute(
        """
        INSERT INTO fund_disclosures (fund_isin, as_of, scheme_title, source, covered_pct, fetched_at)
        VALUES (%s, %s, %s, %s, %s, now())
        ON CONFLICT (fund_isin, as_of) DO UPDATE SET scheme_title = EXCLUDED.scheme_title,
          source = EXCLUDED.source, covered_pct = EXCLUDED.covered_pct, fetched_at = now()
        """,
        (fund_isin, sp.as_of, sp.scheme_title, source, round(sp.covered_pct, 6)),
    )
    cur.executemany(
        """
        INSERT INTO fund_constituents
          (fund_isin, as_of, isin, name, industry, asset_type, pct_nav, market_value_lakh)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """,
        [(fund_isin, sp.as_of, c.isin, c.name, c.industry, c.asset_type, round(c.pct_nav, 8),
          c.market_value_lakh) for c in sp.constituents],
    )
