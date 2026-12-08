"""Company background from Wikipedia (CC BY-SA; the page credits and links each article).

Matching a fund's "HDFC Bank Limited" to the right article is the hard part, so every
match is checked: the article must be a real page (not a disambiguation list), and its
text must look like it describes a company whose name matches ours.
"""

from __future__ import annotations

import json
import re
import time
import urllib.parse
from dataclasses import dataclass

from .disclosures import http_get

PAGE_SEARCH = "https://en.wikipedia.org/w/rest.php/v1/search/page?q={}&limit=5"  # full text
TITLE_SEARCH = "https://en.wikipedia.org/w/rest.php/v1/search/title?q={}&limit=5"  # prefix
SUMMARY = "https://en.wikipedia.org/api/rest_v1/page/summary/{}"

_SUFFIX = re.compile(
    r"(\b(limited|ltd\.?|inc\.?|corp\.?|corporation|plc|class [a-z])|\s[a-c])\s*$", re.IGNORECASE
)
_COMPANY_WORDS = re.compile(
    r"\b(company|companies|bank|conglomerate|manufacturer|corporation|enterprise|firm|"
    r"provider|producer|insurer|lender|retailer|developer|group|maker|multinational|"
    r"subsidiary|holding|exchange|operator|utility|airline|refiner|miner|chain|business|"
    r"brand|listed|publicly traded|services)\b",
    re.IGNORECASE,
)


@dataclass
class Profile:
    title: str
    description: str | None
    extract: str
    url: str


def search_name(name: str) -> str:
    """'HDFC Bank Limited' -> 'HDFC Bank', 'Alphabet Inc A' -> 'Alphabet'."""
    s = name.strip()
    for _ in range(3):  # "Alphabet Inc A": share class, then "Inc"
        s = _SUFFIX.sub("", s).strip(" ,.")
    return s


def _tokens(s: str) -> set[str]:
    # "Divi's" and "Divis" are the same word. "India" stays: "ABB India" is not "ABB".
    s = s.lower().replace("'", "").replace("\u2019", "").replace("&", " and ")
    return {t for t in re.findall(r"[a-z0-9]+", s) if t not in {"the", "of", "and"}}


def name_similarity(name: str, title: str) -> float:
    """Jaccard overlap of key words. Extra words cost: 'ITC' vs 'ITC Entertainment' = 0.5."""
    a, b = _tokens(search_name(name)), _tokens(search_name(title))
    return len(a & b) / len(a | b) if a and b else 0.0


def _hit_score(name: str, hit: dict) -> float:
    """Match on the title or on the redirect that led to it ("HCL Technologies" -> "HCLTech")."""
    return max(
        name_similarity(name, hit.get("title", "")),
        name_similarity(name, hit.get("matched_title") or ""),
    )


# More than half the key words must be shared: rejects "ITC" -> "ITC Entertainment" and
# "ABB India" -> "ABB" (the Swiss parent, a different company), keeps "Maruti Suzuki India"
# -> "Maruti Suzuki".
MIN_SIMILARITY = 0.51


def plausible(name: str, title: str, extract: str) -> bool:
    """Accept only if the article reads like a company and its title matches the name."""
    return bool(_COMPANY_WORDS.search(extract[:400])) and name_similarity(name, title) >= MIN_SIMILARITY


def fetch_profile(name: str) -> Profile | None:
    # Full-text search finds "Federal Bank" for "The Federal Bank Limited"; prefix title
    # search finds exact titles like "ITC Limited" and redirects like "HCL Technologies".
    # Stop as soon as one search returns an exact match.
    hits: list[dict] = []
    queries = [(PAGE_SEARCH, search_name(name)), (TITLE_SEARCH, name), (TITLE_SEARCH, search_name(name))]
    for url, q in dict.fromkeys(queries):
        hits += json.loads(http_get(url.format(urllib.parse.quote(q)), 30)).get("pages", [])
        if any(_hit_score(name, h) >= 0.99 for h in hits):
            break
        time.sleep(0.5)
    ranked = sorted(
        (h for h in hits if h.get("key")),
        key=lambda h: _hit_score(name, h),
        reverse=True,
    )
    for h in ranked[:2]:  # summaries are the expensive call: only the best two candidates
        if _hit_score(name, h) < MIN_SIMILARITY:
            break
        time.sleep(1.0)  # Wikimedia rate-limits anonymous clients; stay well under it
        s = json.loads(http_get(SUMMARY.format(urllib.parse.quote(h["key"], safe="")), 30))
        if s.get("type") != "standard":
            continue  # disambiguation pages, missing pages
        extract = s.get("extract") or ""
        # A redirect from the exact name ("HCL Technologies" -> "HCLTech") vouches for a
        # renamed article whose title alone wouldn't match.
        exact_redirect = _hit_score(name, h) >= 0.99
        if plausible(name, s.get("title", ""), extract) or (
            exact_redirect and bool(_COMPANY_WORDS.search(extract[:400]))
        ):
            return Profile(
                title=s["title"],
                description=s.get("description"),
                extract=extract,
                url=s.get("content_urls", {}).get("desktop", {}).get("page", ""),
            )
    return None
