"""The daily dose: the biggest world and India stories, explained for a beginner.

Not tied to the portfolio. A story is picked because it is big, not because it touches
holdings, so nothing here ever sees holdings or amounts (public-only prompts).

Pipeline (`sunday world-news`):
  1. Fetch general news feeds (headline + link + the feed's own snippet; never the article).
  2. Read Wikipedia's "In the news" box: editors there pick only the world's biggest events,
     so it is our "something important happened" signal.
  3. Editor pass (Haiku): group the new headlines into stories, attach them to stories we
     already have, rate importance. Code keeps a story only if it is rated big AND is
     confirmed: carried by 2+ outlets or featured in "In the news".
  4. Background from Wikipedia (summaries of the pages the story is about), map points
     from their coordinates, one freely licensed photo with its credit.
  5. Writer pass (Haiku) turns it into an easy explainer. Every sentence and key number is
     checked against the sources (`verify.check_claims`); unsupported ones are dropped,
     numbers must appear in the sources, and banned phrasing holds the story back.

A story is rewritten only when new reporting arrives, so the page changes when the news
does, not on a timer.
"""

from __future__ import annotations

import html
import json
import re
import urllib.parse
from dataclasses import dataclass, field

from .disclosures import http_get
from .explain import BANNED
from .llm import Call, generate
from .story import numbers_in
from .verify import check_claims, sentences

FEEDS = {
    "thehindu_india": "https://www.thehindu.com/news/national/feeder/default.rss",
    "thehindu_world": "https://www.thehindu.com/news/international/feeder/default.rss",
    "indianexpress_india": "https://indianexpress.com/section/india/feed/",
    "indianexpress_world": "https://indianexpress.com/section/world/feed/",
    "livemint_news": "https://www.livemint.com/rss/news",
    "bbc_world": "https://feeds.bbci.co.uk/news/world/rss.xml",
    "bbc_india": "https://feeds.bbci.co.uk/news/world/asia/india/rss.xml",
    "guardian_world": "https://www.theguardian.com/world/rss",
    "aljazeera": "https://www.aljazeera.com/xml/rss/all.xml",
    "npr_world": "https://feeds.npr.org/1004/rss.xml",
}
OUTLETS = {  # one name per publisher: two BBC feeds are still one outlet
    "thehindu": "The Hindu", "indianexpress": "Indian Express", "livemint": "Mint",
    "bbc": "BBC", "guardian": "The Guardian", "aljazeera": "Al Jazeera", "npr": "NPR",
}
ITN_URL = ("https://en.wikipedia.org/w/api.php?action=parse&page=Template:In_the_news"
           "&prop=text&format=json&formatversion=2")
SUMMARY_URL = "https://en.wikipedia.org/api/rest_v1/page/summary/{}"
WIKIDATA_COORDS = "https://www.wikidata.org/w/api.php?action=wbgetclaims&property=P625&format=json&entity={}"
PAGEIMAGE_URL = ("https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&piprop=name"
                 "&pilicense=free&format=json&formatversion=2&titles={}")
COMMONS_URL = ("https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo"
               "&iiprop=url|extmetadata|mime&iiurlwidth=1600&format=json&formatversion=2&titles={}")

CATEGORIES = ["India", "World", "Economy", "Science & tech", "Climate", "Health", "Sport"]
# Front page bar: 8+ for the world; 7+ for Indian news (the reader lives there) or for what
# Wikipedia's editors already picked as one of the world's biggest events.
MIN_IMPORTANCE = 8
MIN_IMPORTANCE_INDIA_OR_ITN = 7
MAX_BACKGROUND_CHARS = 2500  # per Wikipedia page


_LIVE = re.compile(r"\blive( updates?| blog)?\b|\bhighlights\b", re.IGNORECASE)


def fallback_headline(rows: list[tuple[str, str, str]]) -> str:
    """A publisher's own headline to show if ours fails the check: the shortest one that
    isn't a live blog ("... Live Updates: ...") or a highlights page."""
    titles = [t for _, t, _ in rows if t and not _LIVE.search(t)] or [t for _, t, _ in rows if t]
    return min(titles, key=len) if titles else ""


def outlet(source: str) -> str:
    return OUTLETS.get(source.split("_")[0], source)


# ---------------------------------------------------------------- Wikipedia "In the news"

@dataclass
class ItnItem:
    text: str
    links: list[str]  # Wikipedia page titles the blurb links to, in order


def parse_itn(page_html: str) -> list[ItnItem]:
    """The blurbs: the first list in the box. 'Ongoing' and 'Recent deaths' come later
    and are skipped (ongoing wars have no single new event; deaths are rarely the big news)."""
    m = re.search(r"<ul>(.*?)</ul>", page_html, re.DOTALL)
    if not m:
        return []
    out = []
    for li in re.findall(r"<li>(.*?)</li>", m.group(1), re.DOTALL):
        links = [urllib.parse.unquote(h).replace("_", " ")
                 for h in re.findall(r'href="/wiki/([^"#?]+)"', li) if ":" not in h]
        text = html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", li))).strip()
        text = re.sub(r"\s*\((pictured|shown)\)", "", text)
        if text:
            out.append(ItnItem(text, list(dict.fromkeys(links))))
    return out


def fetch_itn() -> list[ItnItem]:
    d = json.loads(http_get(ITN_URL, 30))
    return parse_itn(d.get("parse", {}).get("text", ""))


# ---------------------------------------------------------------- Wikipedia pages

@dataclass
class WikiPage:
    title: str
    description: str
    extract: str
    url: str
    lat: float | None = None
    lon: float | None = None
    image_file: str | None = None  # "File:Foo.jpg" on Commons, if the page has a lead image
    wikidata: str | None = None  # "Q974"


def locate(page: WikiPage) -> tuple[float, float] | None:
    """Where a place is. Wikipedia's summary has coordinates for most places but not all
    (the DR Congo page has none); Wikidata's coordinate property (P625) fills the gap."""
    if page.lat is not None and page.lon is not None:
        return page.lat, page.lon
    if not page.wikidata:
        return None
    try:
        d = json.loads(http_get(WIKIDATA_COORDS.format(page.wikidata), 30))
        v = d["claims"]["P625"][0]["mainsnak"]["datavalue"]["value"]
        return float(v["latitude"]), float(v["longitude"])
    except (OSError, ValueError, KeyError, IndexError, TypeError):
        return None


def fetch_summary(title: str) -> WikiPage | None:
    try:
        d = json.loads(http_get(SUMMARY_URL.format(urllib.parse.quote(title.replace(" ", "_"), safe="")), 30))
    except OSError:
        return None
    if d.get("type") != "standard":  # disambiguation pages and misses
        return None
    name = lead_image(d.get("title", title)) if d.get("originalimage") else None
    c = d.get("coordinates") or {}
    return WikiPage(
        title=d.get("title", title), description=d.get("description", ""),
        extract=(d.get("extract") or "")[:MAX_BACKGROUND_CHARS],
        url=(d.get("content_urls") or {}).get("desktop", {}).get("page", ""),
        lat=c.get("lat"), lon=c.get("lon"), wikidata=d.get("wikibase_item"),
        image_file=f"File:{name}" if name else None,
    )


def lead_image(title: str) -> str | None:
    """File name of the page's lead image, only if it is freely licensed (Commons)."""
    try:
        d = json.loads(http_get(PAGEIMAGE_URL.format(urllib.parse.quote(title)), 30))
    except OSError:
        return None
    return ((d.get("query", {}).get("pages") or [{}])[0]).get("pageimage")


_STOPWORDS = {"the", "of", "and", "in", "on", "a", "an", "to", "for", "2026", "2027", "election", "war"}


def relevant(page_title: str, text: str) -> bool:
    """Does a page the editor suggested actually belong to this story? At least one
    distinctive word of its title must appear in the story's own headlines."""
    words = {w for w in re.findall(r"[a-z0-9]+", page_title.lower()) if w not in _STOPWORDS and len(w) > 2}
    have = set(re.findall(r"[a-z0-9]+", text.lower()))
    return bool(words & have)


# ---------------------------------------------------------------- photos

_FREE = re.compile(r"^(cc[ -]by|cc0|public domain|pd\b|pd-)", re.IGNORECASE)


def free_licence(short_name: str) -> bool:
    """CC BY / CC BY-SA / CC0 / public domain. Fair-use and 'all rights reserved' files
    never reach Commons, and anything else (GFDL-only, unclear) is skipped."""
    return bool(_FREE.match(short_name.strip()))


_PERSON = re.compile(
    r"\b(politician|president|prime minister|minister|leader|businessman|businesswoman|executive|"
    r"actor|actress|singer|player|cricketer|footballer|journalist|activist|monarch|king|queen|born)\b",
    re.IGNORECASE,
)


def is_person(page: WikiPage) -> bool:
    return bool(_PERSON.search(page.description))


def photo_candidates(pages: list[WikiPage], place_pages: list[WikiPage], headline: str) -> list[WikiPage]:
    """Which pages' photos may illustrate the story, best first. Places first (a city or
    landmark is always on topic), then the event's pages; a person only if the headline is
    about them, so an Iran story isn't fronted by a portrait of someone it merely quotes."""
    ordered = place_pages + [pg for pg in pages if not is_person(pg)]
    ordered += [pg for pg in pages if is_person(pg) and relevant(pg.title, headline)]
    seen: set[str] = set()
    out = []
    for pg in ordered:
        if pg.image_file and pg.image_file not in seen:
            seen.add(pg.image_file)
            out.append(pg)
    return out


def photo_for(file_title: str) -> dict | None:
    """A Commons photo with what its licence asks for: author, licence, link."""
    if file_title.lower().endswith((".svg", ".gif")):  # flags, logos, maps, animations
        return None
    try:
        d = json.loads(http_get(COMMONS_URL.format(urllib.parse.quote(file_title)), 30))
    except OSError:
        return None
    page = (d.get("query", {}).get("pages") or [{}])[0]
    info = (page.get("imageinfo") or [None])[0]
    if not info or not str(info.get("mime", "")).startswith("image/jpeg"):
        return None
    meta = info.get("extmetadata") or {}

    def val(k):
        return html.unescape(re.sub(r"<[^>]+>", "", (meta.get(k) or {}).get("value", ""))).strip()

    licence = val("LicenseShortName")
    if not free_licence(licence):
        return None
    author = re.sub(r"\s+", " ", val("Artist"))[:80] or "Unknown author"
    return {"src": info.get("thumburl") or info.get("url"), "author": author, "licence": licence,
            "link": info.get("descriptionurl", ""), "width": info.get("thumbwidth"),
            "height": info.get("thumbheight")}


# ---------------------------------------------------------------- editor pass

EDITOR_SYSTEM = """You are the front-page editor of a daily news digest for a young Indian professional who wants to know the big things happening in India and the world, and learn from them.
From the numbered HEADLINES, find the stories that matter. Group headlines about the same event into one story.
Rate "importance" 1-10 for this reader:
- 9-10: history-making: wars starting or ending, major disasters, national elections, landmark court rulings, global economic shocks.
- 7-8: clearly big: major national policy, big economic data or central bank decisions, significant diplomacy, large accidents or attacks, major science or space milestones.
- 4-6: notable but not front page. 1-3: routine, local crime, celebrity, gossip, minor sport, opinion pieces, live blogs, explainers about old news.
Only return stories rated 4 or more. If a story continues one in EXISTING STORIES, set "existing_id" to that id; otherwise 0.
"itn_ids": numbers of IN THE NEWS items describing the same event (empty if none).
"wiki_titles": 1-3 exact English Wikipedia page titles that would give background (the event, the country, the organisation). Prefer titles from IN THE NEWS links when they match. Never invent.
"places": 1-3 specific places where it happened (city, region or country), most specific first.
"category": one of """ + ", ".join(CATEGORIES) + """. Use India for Indian domestic news, World for other countries' politics and conflicts."""

EDITOR_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "stories": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "title": {"type": "STRING"},
                    "category": {"type": "STRING", "enum": CATEGORIES},
                    "region": {"type": "STRING", "description": "e.g. India, South Asia, Middle East, Europe, Global"},
                    "importance": {"type": "INTEGER"},
                    "item_ids": {"type": "ARRAY", "items": {"type": "INTEGER"}},
                    "itn_ids": {"type": "ARRAY", "items": {"type": "INTEGER"}},
                    "existing_id": {"type": "INTEGER"},
                    "wiki_titles": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "places": {"type": "ARRAY", "items": {"type": "STRING"}},
                },
                "required": ["title", "category", "region", "importance", "item_ids", "itn_ids",
                             "existing_id", "wiki_titles", "places"],
            },
        }
    },
    "required": ["stories"],
}


@dataclass
class Headline:
    id: int
    source: str
    title: str
    snippet: str


@dataclass
class Picked:
    title: str
    category: str
    region: str
    importance: int
    item_ids: list[int]
    itn: list[ItnItem]
    existing_id: int | None
    wiki_titles: list[str]
    places: list[str]


def editor_prompt(heads: list[Headline], itn: list[ItnItem], existing: list[tuple[int, str]]) -> str:
    lines = ["HEADLINES:"]
    lines += [f"{h.id}. [{outlet(h.source)}] {h.title}" for h in heads]
    lines += ["", "IN THE NEWS (Wikipedia's pick of the world's biggest current events):"]
    lines += [f"{i}. {it.text}  (links: {'; '.join(it.links[:5])})" for i, it in enumerate(itn)] or ["(none)"]
    lines += ["", "EXISTING STORIES:"]
    lines += [f"{sid}. {t}" for sid, t in existing] or ["(none)"]
    return "\n".join(lines)


def keep(p: Picked, sources_by_item: dict[int, str]) -> bool:
    """Big enough, and confirmed: 2+ different outlets, or Wikipedia's editors picked it."""
    outlets = {outlet(sources_by_item[i]) for i in p.item_ids if i in sources_by_item}
    indian = p.category == "India" or p.region.strip().lower() == "india"  # e.g. an RBI decision (Economy)
    bar = MIN_IMPORTANCE_INDIA_OR_ITN if (p.itn or indian) else MIN_IMPORTANCE
    return p.importance >= bar and (len(outlets) >= 2 or bool(p.itn))


def run_editor(conn, heads: list[Headline], itn: list[ItnItem], existing: list[tuple[int, str]],
               *, eval_run: str | None = None, model: str | None = None) -> list[Picked]:
    if not heads and not itn:
        return []
    res = generate(conn, Call(
        feature="world_editor", system=EDITOR_SYSTEM, prompt=editor_prompt(heads, itn, existing),
        json_schema=EDITOR_SCHEMA, eval_run=eval_run, send_to_cloud_ok=True,  # public headlines only
        **({"model": model} if model else {}),
    ))
    known = {h.id for h in heads}
    existing_ids = {sid for sid, _ in existing}
    out = []
    for s in (res.data or {}).get("stories", []) if isinstance(res.data, dict) else []:
        out.append(Picked(
            title=s.get("title", "").strip(),
            category=s.get("category") if s.get("category") in CATEGORIES else "World",
            region=s.get("region", "").strip(),
            importance=int(s.get("importance") or 0),
            item_ids=[i for i in s.get("item_ids", []) if i in known],  # never trust ids blindly
            itn=[itn[i] for i in s.get("itn_ids", []) if isinstance(i, int) and 0 <= i < len(itn)],
            existing_id=s.get("existing_id") if s.get("existing_id") in existing_ids else None,
            wiki_titles=[t for t in s.get("wiki_titles", []) if t][:3],
            places=[t for t in s.get("places", []) if t][:3],
        ))
    return out


# ---------------------------------------------------------------- writer pass

@dataclass(frozen=True)
class PublicWorldContext:
    """Everything the writer may see. Public information only."""

    reports: tuple[str, ...]  # "[Outlet] headline. snippet"
    itn: tuple[str, ...]  # Wikipedia "In the news" blurbs about this event
    background: tuple[tuple[str, str], ...]  # (page title, summary text)
    # A publisher's own headline, shown if ours doesn't pass the check.
    fallback_headline: str = ""

    def news_text(self) -> str:
        return "\n".join(self.reports + self.itn)

    def source_text(self) -> str:
        return self.news_text() + "\n\n" + "\n\n".join(f"{t}: {x}" for t, x in self.background)


WRITER_SYSTEM = """You explain one big news story to a curious beginner in India: smart, busy, not an expert. The goal is that they understand it in under two minutes.
Write in plain, warm English. Short sentences (under 20 words). No jargon without explaining it. No hype, no opinion.
Use ONLY facts in REPORTS, IN THE NEWS and BACKGROUND. Never add facts, numbers, names, dates or causes from your own knowledge. If the sources are vague, be vague.
Keep plans as plans and claims as claims: "says", "plans to", "offered to", "is accused of" must stay that way ("offered help" is not "help is coming").
Write about the event itself; never mention "the sources", "reports" or "the background".
Fields:
- "headline": what happened, in at most 12 plain words.
- "one_line": one sentence a 15-year-old would understand: the whole story in brief.
- "what_happened": 2-4 short sentences, the key facts from REPORTS and IN THE NEWS, most important first.
- "key_numbers": 0-3 quantities that show the scale of the story (counts, amounts, percentages), each copied exactly from the sources, with a short label (e.g. value "62", label "people killed"). Never dates or years. Empty if there are none.
- "why_india": 1-2 sentences on why this matters to India or Indians, only if the sources give a clear link; otherwise "".
- "why_world": 1-2 sentences on why this event matters more broadly, based on the sources. About this event, not general truths ("earthquakes can be deadly").
Don't define words inside sentences; definitions go in "terms".
- "background": 2-3 sentences of context from BACKGROUND that make the story make sense (who, where, what led here).
- "watch": one neutral open question worth following, e.g. "Will the two sides agree to talks?"
- "terms": 0-3 words from the story a beginner may not know (e.g. "referendum", "repo rate", "delimitation"), each explained in one simple sentence. Never everyday words a teenager knows ("skyscraper", "drone", "election").
Never give investment advice or predictions about markets or prices."""

WRITER_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "headline": {"type": "STRING"},
        "one_line": {"type": "STRING"},
        "what_happened": {"type": "ARRAY", "items": {"type": "STRING"}},
        "key_numbers": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {"value": {"type": "STRING"}, "label": {"type": "STRING"}},
                "required": ["value", "label"],
            },
        },
        "why_india": {"type": "STRING"},
        "why_world": {"type": "STRING"},
        "background": {"type": "STRING"},
        "watch": {"type": "STRING"},
        "terms": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {"term": {"type": "STRING"}, "meaning": {"type": "STRING"}},
                "required": ["term", "meaning"],
            },
        },
    },
    "required": ["headline", "one_line", "what_happened", "key_numbers", "why_india", "why_world",
                 "background", "watch", "terms"],
}


def writer_prompt(ctx: PublicWorldContext) -> str:
    parts = ["REPORTS:", *ctx.reports, "", "IN THE NEWS:", *(ctx.itn or ("(none)",)), "", "BACKGROUND:"]
    parts += [f"## {t}\n{x}" for t, x in ctx.background] or ["(none)"]
    return "\n".join(parts)


@dataclass
class Claims:
    """Every checkable sentence of an explainer, with where it lives, so verdicts can be
    applied back field by field."""

    items: list[tuple[str, int, str]] = field(default_factory=list)  # (field, index, sentence)

    def add(self, name: str, idx: int, text: str):
        for s in sentences(text):
            self.items.append((name, idx, s))


def collect_claims(c: dict) -> Claims:
    cl = Claims()
    if c.get("headline"):
        cl.items.append(("headline", 0, c["headline"]))
    for f in ("one_line", "why_india", "why_world", "background"):
        cl.add(f, 0, c.get(f, ""))
    for i, s in enumerate(c.get("what_happened", [])):
        cl.add("what_happened", i, s)
    for i, k in enumerate(c.get("key_numbers", [])):
        cl.items.append(("key_numbers", i, f"{k.get('value', '')} {k.get('label', '')}".strip()))
    return cl


def apply_verdicts(c: dict, cl: Claims, ok: list[bool]) -> tuple[dict, list[str]]:
    """Drop unsupported sentences; a bullet or key number goes if any part of it fails."""
    dropped = [s for (_, _, s), v in zip(cl.items, ok, strict=True) if not v]
    bad = {(f, i) for (f, i, _), v in zip(cl.items, ok, strict=True) if not v}
    out = dict(c)
    if ("headline", 0) in bad:
        out["headline"] = ""
    for f in ("one_line", "why_india", "why_world", "background"):
        keep_s = [s for (ff, _, s), v in zip(cl.items, ok, strict=True) if ff == f and v]
        out[f] = " ".join(keep_s)
    out["what_happened"] = [s for i, s in enumerate(c.get("what_happened", [])) if ("what_happened", i) not in bad]
    out["key_numbers"] = [k for i, k in enumerate(c.get("key_numbers", [])) if ("key_numbers", i) not in bad]
    return out, dropped


_NUMBER_WORDS = {w: str(i) for i, w in enumerate(
    ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"])}


def source_numbers(source: str) -> set[str]:
    """Numbers in the sources, counting spelled-out ones: "four Republicans" grounds "4"."""
    words = {_NUMBER_WORDS[w] for w in re.findall(r"[a-z]+", source.lower()) if w in _NUMBER_WORDS}
    return numbers_in(source) | words


def ungrounded_numbers(c: dict, source: str) -> set[str]:
    text = " ".join([c.get("headline", ""), c.get("one_line", ""), " ".join(c.get("what_happened", [])),
                     c.get("why_india", ""), c.get("why_world", ""), c.get("background", ""),
                     " ".join(f"{k.get('value', '')} {k.get('label', '')}" for k in c.get("key_numbers", []))])
    return numbers_in(text) - source_numbers(source)


def drop_ungrounded_tiles(c: dict, source: str) -> dict:
    """Key-number tiles are optional: one the sources don't back goes on its own, rather than
    holding back the whole story."""
    have = source_numbers(source)
    keep_k = [k for k in c.get("key_numbers", []) if numbers_in(f"{k.get('value', '')} {k.get('label', '')}") <= have]
    return {**c, "key_numbers": keep_k}


def banned_in(c: dict) -> list[str]:
    texts = [c.get(k, "") for k in ("headline", "one_line", "why_india", "why_world", "background", "watch")]
    texts += c.get("what_happened", [])
    return [m.group(0) for t in texts for m in BANNED.finditer(t or "")]


def write_explainer(conn, ctx: PublicWorldContext, *, subject: str | None = None,
                    model: str | None = None, eval_run: str | None = None) -> tuple[dict, dict]:
    res = generate(conn, Call(
        feature="world_story", system=WRITER_SYSTEM, prompt=writer_prompt(ctx), json_schema=WRITER_SCHEMA,
        subject=subject, eval_run=eval_run, send_to_cloud_ok=True,  # PublicWorldContext: public text only
        **({"model": model} if model else {}),
    ))
    raw = res.data if isinstance(res.data, dict) else {}
    source = ctx.source_text()
    cl = collect_claims(raw)
    claims = [s for _, _, s in cl.items]
    ok = check_claims(conn, source, claims, feature="verify_world", subject=subject, eval_run=eval_run)
    # A second, independent check of what passed: one pass let through inferences ("Veloria is one
    # of six members") and definitions from the model's own knowledge. Shown only if both agree.
    passed = [i for i, v in enumerate(ok) if v]
    again = check_claims(conn, source, [claims[i] for i in passed], feature="verify_world_2",
                         subject=subject, eval_run=eval_run)
    for i, v in zip(passed, again, strict=True):
        ok[i] = v
    content, dropped = apply_verdicts(raw, cl, ok)
    # The headline is a summary of what_happened; if every fact was dropped, it goes too.
    if not content["what_happened"]:
        content["headline"] = ""
    elif not content.get("headline"):
        content["headline"] = ctx.fallback_headline
    content = drop_ungrounded_tiles(content, source)
    bad_numbers = ungrounded_numbers(content, source)
    banned = banned_in(content)
    metrics = {
        "verified_rate": (sum(ok) / len(ok)) if ok else 1.0,
        "dropped_claims": dropped,
        "bad_numbers": sorted(bad_numbers),
        "banned": banned,
        "usable": bool(content["what_happened"] and content.get("headline") and not bad_numbers and not banned),
        "latency_ms": res.latency_ms,
        "model_version": res.model_version,
        "trace_id": res.trace_id,
    }
    return content, metrics
