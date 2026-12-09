"""News from publisher RSS feeds: fetch, flag tips, tag companies, group duplicates.

Rules (see CLAUDE.md): keep only headline + link + the feed's own snippet, never the
article; identify honestly; sources that refuse scripts (Business Standard, BSE) are not
used. We fetch whole general feeds and tag locally, so no site learns what we own.
"""

from __future__ import annotations

import html
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime

from .disclosures import http_get
from .profiles import search_name

FEEDS = {
    "et_markets": "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms",
    "et_stocks": "https://economictimes.indiatimes.com/markets/stocks/news/rssfeeds/2146842.cms",
    "livemint_markets": "https://www.livemint.com/rss/markets",
    "livemint_companies": "https://www.livemint.com/rss/companies",
    "moneycontrol_latest": "https://www.moneycontrol.com/rss/latestnews.xml",
    "businessline_markets": "https://www.thehindubusinessline.com/markets/feeder/default.rss",
}
SNIPPET_CHARS = 280


@dataclass
class FeedItem:
    source: str
    url: str
    title: str
    snippet: str
    published_at: datetime


def _clean(text: str | None) -> str:
    t = html.unescape(re.sub(r"<[^>]+>", " ", text or ""))
    return re.sub(r"\s+", " ", t).strip()


def parse_rss(source: str, xml_text: str) -> list[FeedItem]:
    root = ET.fromstring(xml_text)
    out = []
    for it in root.iter("item"):
        title = _clean(it.findtext("title"))
        url = (it.findtext("link") or "").strip()
        if not title or not url:
            continue
        try:
            when = parsedate_to_datetime(it.findtext("pubDate") or "")
            when = when if when.tzinfo else when.replace(tzinfo=UTC)
        except (TypeError, ValueError):
            when = datetime.now(UTC)
        snippet = _clean(it.findtext("description"))
        if len(snippet) > SNIPPET_CHARS:
            snippet = snippet[:SNIPPET_CHARS].rsplit(" ", 1)[0] + "…"
        out.append(FeedItem(source, url, title, snippet, when))
    return out


def fetch_feed(source: str) -> list[FeedItem]:
    return parse_rss(source, http_get(FEEDS[source], 30).decode("utf-8", "replace"))


# ---------------------------------------------------------------- tips

_N = r"(?:\d+|two|three|four|five|six|seven|eight|nine|ten)"  # "4 stocks" or "four stocks"

_TIP = re.compile(
    # Brokerage calls and tips
    r"\b(buy|sell|accumulate|add|reduce)\b[^.;:]{0,40}\b(target|tgt|stop ?loss)\b|"
    r"\bstocks? to (buy|sell|watch)\b|\btarget (price|of rs)\b|\bmultibagger\b|"
    r"\b(buy|sell) (call|rating)\b|\bstock picks?\b|\btrading (ideas?|calls?)\b|"
    r"\bbroker['\u2019]?s call\b|\bupside\b|\bsees? [^.]{0,30}rising up to\b|\b(outperform|underperform|overweight|underweight)\b|"
    r"\bbuy,? sell,? or hold\b|"
    # Technical-analysis screens: companies listed for a chart pattern, not for news
    # "among 8 largecap stocks", "7 Nifty 500 stocks delivered", "among top 10 dividend stocks"
    rf"\bamong (top )?{_N} (?:[\w-]+ ){{0,3}}stocks\b|\b{_N} (?:[\w-]+ ){{0,3}}stocks "
    r"(showing|closing|that|with|in|delivered|saw|hit|to)\b|\bRSI\b|\bVWAP\b|"
    r"\b\d+ ?DMA\b|\bbreakout\b|\bcandlestick\b|\bmarubozu\b|\b52-week (highs?|lows?)\b",
    re.IGNORECASE,
)


def is_tip(title: str, snippet: str = "") -> bool:
    """Brokerage calls, tips and technical screens: opinions or chart patterns, not news
    about what a company did."""
    return bool(_TIP.search(title) or _TIP.search(snippet[:160]))


# Live blogs and market wraps name many companies in passing. Same rule as isMarketWrap in
# apps/web/src/lib/news.ts: keep the two in step.
_MARKET_WRAP = re.compile(
    r"\b(stock market (live|highlights|today)|sensex today|markets? live|closing bell|opening bell|"
    r"market wrap)\b|^(sensex|nifty|stocks)\b[^:]{0,60}\b(points|pts|flat|higher|lower|drift)",
    re.IGNORECASE,
)


def is_market_wrap(title: str) -> bool:
    return bool(_MARKET_WRAP.search(title))


# ---------------------------------------------------------------- tagging

# Well-known short forms that full-name matching would miss. Matched case-sensitively.
ACRONYMS = {
    "Larsen & Toubro": ["L&T"],
    "State Bank of India": ["SBI"],
    "Hindustan Unilever": ["HUL"],
    "Hindustan Aeronautics": ["HAL"],
    "Bharat Electronics": ["BEL"],
    "Oil & Natural Gas Corporation": ["ONGC"],
    "Tata Consultancy Services": ["TCS"],
    "Bharat Heavy Electricals": ["BHEL"],
    "HCL Technologies": ["HCLTech"],
    "Housing Development Finance Corporation": ["HDFC Ltd"],
}

# Names that are also the trading venue: "lists on NSE, BSE" is not news about BSE Ltd.
_VENUES = {"BSE", "NSE", "MCX"}

_GENERIC_SINGLE = {
    "coal", "titan", "power", "india", "bank", "steel", "gas", "oil", "energy", "finance", "capital",
    "global", "max", "solar", "federal", "prestige", "union", "indian", "national", "united",
}


def aliases_for(name: str) -> list[tuple[str, bool]]:
    """Ways a headline may name a company: [(alias, case_sensitive)].

    'Power Grid Corporation of India Limited' -> Power Grid Corporation of India,
    Power Grid Corporation, Power Grid. Single generic words ('Coal', 'Titan') are never
    aliases on their own: 'Coal prices rise' is not about Coal India.
    """
    base = search_name(name).replace(" and ", " & ")
    base = re.sub(r"\s+", " ", base).strip(" .,")
    base = re.sub(r"^the\s+", "", base, flags=re.IGNORECASE)  # "The Federal Bank" -> "Federal Bank"
    cands = {base}
    words = base.split()
    if len(words) >= 3 and words[-1].lower() == "india":
        cands.add(" ".join(words[:-1]))
    m = re.match(r"(.+?)\s+(Corporation|Company|Industries|Enterprises|Institute)\b", base)
    if m and len(m.group(1).split()) >= 2:
        cands.add(m.group(1))
    out: list[tuple[str, bool]] = []
    for c in cands:
        w = c.split()
        # One word: never a generic word; short ones only as uppercase acronyms ("ITC").
        if len(w) == 1 and (c.lower() in _GENERIC_SINGLE or (len(c) < 4 and not c.isupper())):
            continue
        if c.upper() in _VENUES:  # the company only by its full name: "BSE Ltd"
            out += [(f"{c} Ltd", False), (f"{c} Limited", False)]
            continue
        out.append((c, len(w) == 1))  # one word: require exact case ("Infosys", not "infosys")
    for full, acr in ACRONYMS.items():
        if search_name(name).lower().startswith(full.lower()):
            out += [(a, True) for a in acr]
    return out


@dataclass
class AliasIndex:
    patterns: list[tuple[re.Pattern, str, str]]  # (regex, isin, alias), longest alias first

    @classmethod
    def build(cls, companies: dict[str, str]) -> AliasIndex:
        """companies: {isin: name}."""
        pats = []
        for isin, name in companies.items():
            for alias, case_sensitive in aliases_for(name):
                body = re.escape(alias).replace(r"\ ", r"\s+").replace(r"\&", r"(?:&|and)")
                rx = re.compile(
                    r"(?<![\w&])" + body + r"(?![\w&])",
                    0 if case_sensitive else re.IGNORECASE,
                )
                pats.append((rx, isin, alias))
        pats.sort(key=lambda p: -len(p[2]))
        return cls(pats)

    def tag(self, text: str) -> dict[str, str]:
        """{isin: matched alias}. Longer aliases claim their span first, so 'HDFC Bank'
        inside 'HDFC Bank's' doesn't also fire a shorter overlapping alias elsewhere."""
        taken: list[tuple[int, int]] = []
        found: dict[str, str] = {}
        for rx, isin, alias in self.patterns:
            for m in rx.finditer(text):
                if any(m.start() < e and s < m.end() for s, e in taken):
                    continue
                taken.append((m.start(), m.end()))
                found.setdefault(isin, alias)
        return found


# ---------------------------------------------------------------- duplicates

_STOP = {"the", "a", "an", "of", "to", "in", "on", "for", "and", "as", "at", "by", "with", "is",
         "its", "from", "after", "over", "amid", "q2", "q3", "fy27", "rs", "cr", "crore"}


def title_tokens(title: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]+", title.lower()) if t not in _STOP and len(t) > 1}


def same_story(a: str, b: str, threshold: float = 0.5) -> bool:
    ta, tb = title_tokens(a), title_tokens(b)
    return bool(ta and tb) and len(ta & tb) / len(ta | tb) >= threshold
