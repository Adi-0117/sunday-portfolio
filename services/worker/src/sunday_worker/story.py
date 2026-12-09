"""AI story cards: "what happened / why it matters / what to watch" for one news story.

Written from the public headline + the feed's snippet only (we never fetch the article).
Personal context ("this touches ₹2,495 of yours") is added by the app afterwards, on the
user's machine; the model never sees holdings or amounts.

Grounding: every number the model writes in "what_happened" must appear in the headline or
snippet. Invented figures are the worst failure for a news summary, and this catches them
in code. Cards that fail the check are stored but flagged, and the page doesn't show them.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .explain import BANNED
from .llm import Call, generate
from .verify import check_claims, sentences


@dataclass(frozen=True)
class PublicStoryContext:
    """Everything the story writer may see. Public information only."""

    headline: str
    snippet: str
    source: str
    companies: tuple[str, ...]  # names of companies the story mentions


SYSTEM = """You turn one news headline and its short summary into a card for a beginner investor who owns shares in the companies mentioned, directly or through mutual funds.
Rules:
- "what_happened": 1-2 plain sentences using ONLY facts in the HEADLINE and SUMMARY. Copy any number exactly as written there; never add numbers, dates, names or causes that aren't in them. If the text is vague, be vague.
- "why_it_matters": 1-2 sentences on why a shareholder of the company might care, in general terms (e.g. what a CEO exit or a big order can mean for a business). Don't invent new facts about this event.
- "watch": one neutral question worth following up on, e.g. "Who will replace her, and when?"
- Keep plans, reports and talks as plans, reports and talks: "said to sell" is not "sold", "plans to raise" is not "raised".
- "terms": 0-2 finance or business words from the text a beginner may not know (e.g. "block deal", "QIP"), explained simply. Never everyday words like "executive", "company" or "shares".
- Never give buy/sell/hold advice, price targets, or predictions about the share price."""

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "what_happened": {"type": "STRING"},
        "why_it_matters": {"type": "STRING"},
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
    "required": ["what_happened", "why_it_matters", "watch", "terms"],
}


def build_prompt(ctx: PublicStoryContext) -> str:
    return (
        f"HEADLINE: {ctx.headline}\n"
        f"SUMMARY: {ctx.snippet or '(none)'}\n"
        f"SOURCE: {ctx.source}\n"
        f"COMPANIES MENTIONED: {', '.join(ctx.companies) or 'none'}"
    )


_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")


def numbers_in(text: str) -> set[str]:
    """'Rs 5,000 crore, up 12.5%' -> {'5000', '12.5'}. Commas dropped so '5,000' == '5000'."""
    return {m.group(0).replace(",", "").rstrip(".") for m in _NUM.finditer(text)}


def numbers_grounded(written: str, source: str) -> bool:
    return numbers_in(written) <= numbers_in(source)


def story_banned(content: dict) -> list[str]:
    texts = [content.get(k, "") for k in ("what_happened", "why_it_matters", "watch")]
    return [m.group(0) for t in texts for m in BANNED.finditer(t or "")]


def write_card(conn, ctx: PublicStoryContext, *, subject: str | None = None,
               model: str | None = None, eval_run: str | None = None) -> tuple[dict, dict]:
    res = generate(conn, Call(
        feature="news_card",
        system=SYSTEM,
        prompt=build_prompt(ctx),
        json_schema=SCHEMA,
        subject=subject,
        eval_run=eval_run,
        send_to_cloud_ok=True,  # PublicStoryContext holds only public text
        **({"model": model} if model else {}),
    ))
    content = res.data if isinstance(res.data, dict) else {}
    source = f"{ctx.headline} {ctx.snippet}"

    # Second pass: check each "what happened" sentence against the headline + summary.
    said = sentences(content.get("what_happened", ""))
    ok = check_claims(conn, source, said, feature="verify_story", subject=subject, eval_run=eval_run)
    content["what_happened"] = " ".join(s for s, v in zip(said, ok, strict=True) if v)

    metrics = {
        "verified_rate": (sum(ok) / len(ok)) if ok else 1.0,
        "dropped_claims": [s for s, v in zip(said, ok, strict=True) if not v],
        "usable": bool(content["what_happened"]),
        "numbers_grounded": numbers_grounded(content.get("what_happened", ""), source),
        "banned": story_banned(content),
        "latency_ms": res.latency_ms,
        "model_version": res.model_version,
        "trace_id": res.trace_id,
    }
    return content, metrics
