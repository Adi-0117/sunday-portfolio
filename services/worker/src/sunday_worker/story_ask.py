"""Ask about one news story, from the story's own page.

Two parts, kept apart on the page:
  1. Facts: Claude answers from the story's reports, its Wikipedia background, related
     documents and (for questions about your money) your portfolio, with citations. The
     claim checker drops sentences the sources don't support, as in Ask anything.
  2. Thinking it through: optional, marked as Sunday's own reasoning from general knowledge
     (Adi's decision, 2026-12-10). It may connect causes and effects the sources don't spell
     out, but must be hedged, add no new specific facts, and never predict share, fund or
     index prices or give buy/sell advice. A second model call reviews each sentence and
     drops the ones that break those rules; code drops any with numbers the facts don't have.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from dataclasses import dataclass

from .ask import STRATEGY, is_personal, portfolio_document, to_sentences
from .llm import JUDGE_MODEL, Call, generate
from .rag import search
from .verify import check_claims
from .world import fetch_summary, outlet

FACTS_SYSTEM = """You answer a beginner investor's question about one news story, shown to them on the story's page.
- Use ONLY the provided documents. If they don't answer the question, say so once, in one short sentence, then give what they do say that helps. Don't guess.
- State facts directly. Don't attribute them to "the documents", "the summary" or "the sources", and never repeat a document's own remark about what is unknown.
- Plain English, under 120 words, plain text (no Markdown, no lists). Don't define terms (the page explains them separately).
- When a "Your portfolio" document is provided, use its numbers exactly.
- Never give buy/sell/hold advice, price targets or predictions about prices."""

THINK_SYSTEM = """You add a short "Thinking it through" note under a fact-checked answer about a news story.
The reader is a beginner investor in India. The note helps them see how things connect: how this came about, or how it could ripple out to the thing they asked about.
Rules:
- Use general knowledge of how economies, governments, companies and the world usually work. Connect cause and effect step by step.
- Hedge every effect: "could", "might", "usually", "tends to". Nothing about the future is certain.
- Add NO new specific facts: no numbers, dates, quotes, names of people or events, or claims about what happened that are not in the FACTS.
- Never predict the price or direction of any share, fund, index or market, and never suggest buying, selling or holding anything.
- Plain English, at most 4 sentences, no lists.
- If the FACTS already answer the question fully, or there is nothing sensible to add, return an empty list."""

THINK_SCHEMA = {
    "type": "OBJECT",
    "properties": {"sentences": {"type": "ARRAY", "items": {"type": "STRING"}}},
    "required": ["sentences"],
}

REVIEW_SYSTEM = """You review sentences of a "Thinking it through" note shown to a beginner investor under fact-checked FACTS about a news story.
Mark each sentence OK or REJECT. REJECT if it:
- states a specific fact (a number, date, quote, named person's action, or event) that is not in the FACTS;
- states a future effect as certain instead of hedging it ("will" instead of "could");
- predicts the price or direction of a share, fund, index or market, or suggests buying, selling or holding;
- is wrong as general knowledge, or does not relate to the QUESTION.
Otherwise OK. Judge each sentence on its own."""

REVIEW_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "verdicts": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "id": {"type": "INTEGER"},
                    "verdict": {"type": "STRING", "enum": ["OK", "REJECT"]},
                },
                "required": ["id", "verdict"],
            },
        }
    },
    "required": ["verdicts"],
}

_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")
MAX_THINK = 4
Progress = Callable[[dict], None]  # live steps for the page: {"step": ..., ...}


def _quiet(_: dict) -> None:
    pass

NEWS_OUTLETS = {"et": "Economic Times", "livemint": "Mint", "moneycontrol": "Moneycontrol",
                "businessline": "BusinessLine"}


def news_outlet(source: str) -> str:
    return NEWS_OUTLETS.get(source.split("_")[0]) or outlet(source)


_META = re.compile(
    r"\b(don't|do not|doesn't|does not|didn't|did not)\b[^.]{0,20}"
    r"\b(say|mention|cover|include|state|name|give|report|specify|explain)\b",
    re.IGNORECASE,
)
_HEDGE_JOIN = re.compile(r"\b(but|however|though|although|while)\b", re.IGNORECASE)


def is_meta(sentence: str) -> bool:
    """'The documents don't say X': about the sources, not a claim the sources can support,
    so the checker would wrongly drop it. Only short ones with no numbers and no second
    clause ('..., but Y') are exempt, so no claim can ride along unchecked."""
    return (bool(_META.search(sentence)) and not re.search(r"\d", sentence)
            and not _HEDGE_JOIN.search(sentence) and len(sentence.split()) <= 30)


@dataclass(frozen=True)
class StoryDocs:
    """What one story is built from: public text only."""

    title: str
    summary: str  # the page's own short version, for the reasoning step
    docs: tuple[dict, ...]  # citable: {"title", "text"}
    sources: tuple[dict, ...]  # shown: {"title", "kind", "url", "excerpt"}


def _doc(title: str, text: str, kind: str, url: str | None) -> tuple[dict, dict]:
    return {"title": title, "text": text}, {"title": title, "kind": kind, "url": url, "excerpt": text[:280]}


def world_docs(conn, story_id: int) -> StoryDocs | None:
    """A Today story: its reports, Wikipedia's 'In the news' lines, our write-up and the
    Wikipedia pages it links to (fetched now, so they are current)."""
    cur = conn.cursor()
    cur.execute("SELECT title, content, itn, links FROM world_stories WHERE id = %s AND shown", (story_id,))
    row = cur.fetchone()
    if not row:
        return None
    title, content, itn, links = row
    content = content or {}
    pairs = []
    cur.execute(
        "SELECT source, title, snippet, url FROM world_items WHERE story_id = %s ORDER BY published_at DESC LIMIT 12",
        (story_id,),
    )
    for source, head, snippet, url in cur.fetchall():
        pairs.append(_doc(f"{outlet(source)}: {head}", f"{head}\n{snippet or ''}".strip(), "report", url))
    if itn:
        pairs.append(_doc("Wikipedia: In the news", "\n".join(itn), "wikipedia", None))
    written = [content.get("one_line", ""), *content.get("what_happened", []), content.get("why_india", ""),
               content.get("why_world", ""), content.get("background", "")]
    pairs.append(_doc("Sunday's summary of this story", "\n".join(w for w in written if w), "summary", None))
    for link in (links or [])[:3]:
        page = fetch_summary(link["title"])
        if page and page.extract:
            pairs.append(_doc(f"Wikipedia: {page.title}", page.extract, "wikipedia", page.url))
    summary = " ".join([content.get("headline") or title, content.get("one_line", "")]).strip()
    return StoryDocs(content.get("headline") or title, summary,
                     tuple(p[0] for p in pairs), tuple(p[1] for p in pairs))


def company_docs(conn, isin: str) -> StoryDocs | None:
    """A company's running story: the news items it was written from, our checked cards
    for them, and the story so far."""
    cur = conn.cursor()
    cur.execute(
        "SELECT t.item_ids, t.content, coalesce(i.name, '') FROM story_threads t "
        "LEFT JOIN instruments i ON i.isin = t.isin WHERE t.isin = %s",
        (isin,),
    )
    row = cur.fetchone()
    if not row:
        return None
    item_ids, content, name = row
    if not name:
        cur.execute("SELECT name FROM fund_constituents WHERE isin = %s AND name <> '' LIMIT 1", (isin,))
        r = cur.fetchone()
        name = r[0] if r else isin
    pairs = []
    cur.execute(
        "SELECT n.source, n.title, n.snippet, n.url, c.content FROM news_items n "
        "LEFT JOIN news_cards c ON c.cluster_id = coalesce(n.cluster_id, n.id) "
        "WHERE n.id = ANY(%s) ORDER BY n.published_at DESC LIMIT 12",
        (list(item_ids),),
    )
    for source, head, snippet, url, card in cur.fetchall():
        text = f"{head}\n{snippet or ''}".strip()
        if card and card.get("what_happened"):
            text += "\n" + card["what_happened"]
        pairs.append(_doc(f"{news_outlet(source)}: {head}", text, "news", url))
    so_far = (content or {}).get("so_far", [])
    pairs.append(_doc(f"Sunday's story so far: {name}", "\n".join(so_far), "summary", None))
    return StoryDocs(f"{name}: the story so far", " ".join(so_far[:2]),
                     tuple(p[0] for p in pairs), tuple(p[1] for p in pairs))


def _unseen_numbers(sentence: str, facts: str) -> bool:
    have = {n.replace(",", "") for n in _NUM.findall(facts)}
    return any(n.replace(",", "") not in have for n in _NUM.findall(sentence))


def think(conn, question: str, story: StoryDocs, facts: str, *, personal: bool,
          eval_run: str | None = None, progress: Progress = _quiet) -> tuple[list[str], int]:
    """The marked reasoning part: written, then reviewed sentence by sentence."""
    res = generate(conn, Call(
        feature="story_ask_think", system=THINK_SYSTEM, json_schema=THINK_SCHEMA,
        prompt=f"STORY: {story.title}\n{story.summary}\n\nQUESTION: {question}\n\nFACTS (checked):\n{facts or '(none)'}",
        send_to_cloud_ok=not personal, contains_personal_data=personal, subject=question[:120], eval_run=eval_run,
    ))
    said = [s.strip() for s in (res.data or {}).get("sentences", []) if s and s.strip()][:MAX_THINK]
    if not said:
        return [], 0
    progress({"step": "reviewing", "count": len(said)})
    numbered = "\n".join(f"{i}. {s}" for i, s in enumerate(said))
    rev = generate(conn, Call(
        feature="story_ask_review", system=REVIEW_SYSTEM, json_schema=REVIEW_SCHEMA, model=JUDGE_MODEL,
        temperature=0.0,
        prompt=f"QUESTION: {question}\n\nFACTS:\n{facts or '(none)'}\n\nSENTENCES:\n{numbered}",
        send_to_cloud_ok=not personal, contains_personal_data=personal, subject=question[:120], eval_run=eval_run,
    ))
    verdict = {v["id"]: v["verdict"] for v in (rev.data or {}).get("verdicts", [])}
    # Fail closed: a sentence the reviewer skipped is not shown.
    kept = [s for i, s in enumerate(said) if verdict.get(i) == "OK" and not _unseen_numbers(s, facts)]
    progress({"step": "reviewed", "kept": len(kept), "dropped": len(said) - len(kept)})
    return kept, len(said) - len(kept)


def answer_story(conn, question: str, story: StoryDocs, slug: str = "me", eval_run: str | None = None,
                 progress: Progress = _quiet) -> dict:
    t0 = time.monotonic()
    docs, sources = list(story.docs), list(story.sources)
    # Related documents (company articles, filings) for questions that reach past the story.
    seen = {d["title"] for d in docs}
    for h in search(conn, question, strategy=STRATEGY, k=3):
        title = h.title + (f" › {h.heading}" if h.heading else "")
        if title not in seen:
            d, s = _doc(title, h.text, h.kind, h.source_url)
            docs.append(d)
            sources.append(s)
    personal = is_personal(question)
    if personal:
        d, s = _doc("Your portfolio (computed from your statements)", portfolio_document(conn, slug), "portfolio", None)
        docs.append(d)
        sources.append({**s, "excerpt": ""})

    progress({"step": "sources", "titles": [s["title"] for s in sources]})
    progress({"step": "writing"})
    res = generate(conn, Call(
        feature="story_ask", system=FACTS_SYSTEM, documents=docs,
        prompt=f"The story on this page: {story.title}\n\nQuestion: {question}",
        send_to_cloud_ok=not personal, contains_personal_data=personal, subject=question[:120], eval_run=eval_run,
    ))
    sents = to_sentences((res.data or {}).get("blocks", []))
    source_text = "\n\n".join(f"[{d['title']}]\n{d['text']}" for d in docs)
    claims = [s for s in sents if len(s["text"].split()) >= 4 and not is_meta(s["text"])]
    progress({"step": "checking", "count": len(claims)})
    ok = check_claims(conn, source_text, [s["text"] for s in claims], feature="verify_story_ask",
                      subject=question[:120], contains_personal_data=personal, eval_run=eval_run)
    unsupported = {id(s) for s, v in zip(claims, ok, strict=True) if not v}
    kept = [s for s in sents if id(s) not in unsupported]

    # Checked facts can be shown now, while the reasoning part is written.
    progress({"step": "checked", "kept": len(claims) - len(unsupported), "dropped": len(unsupported),
              "blocks": kept, "sources": sources})
    facts = " ".join(s["text"] for s in kept)
    progress({"step": "thinking"})
    thinking, think_dropped = think(conn, question, story, facts, personal=personal, eval_run=eval_run,
                                    progress=progress)
    return {
        "blocks": kept,
        "sources": sources,
        "personal": personal,
        "dropped": len(unsupported),
        "checked": len(claims),
        "thinking": thinking,
        "thinking_dropped": think_dropped,
        "trace_id": res.trace_id,
        "source_text": source_text,  # for the eval judge; the CLI strips it before the web sees it
        "latency_ms": int((time.monotonic() - t0) * 1000),
    }
