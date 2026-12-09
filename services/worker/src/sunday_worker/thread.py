"""Story mode: "the story so far" for one company, from its last few news stories in date order.

Written from public text only: each story's date, headline and feed snippet. The model
sees the company's name, never holdings or amounts.

Every sentence is checked against all the stories together; unsupported ones are dropped.
The usual trap is a link the sources never make ("after the CEO quit, shares fell"):
two events side by side are not cause and effect. The prompt forbids it and the checker's
rubric treats unstated inferences as unsupported.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

from .explain import BANNED
from .llm import Call, generate
from .story import numbers_grounded
from .verify import check_claims

MAX_CHAPTERS = 6

# Sentences about the reporting rather than the events ("the stories do not link them").
_META = re.compile(r"\bstor(y|ies)\b|\b(do|does|did) not (link|say|connect)\b|\bwere reported\b",
                   re.IGNORECASE)


@dataclass(frozen=True)
class Chapter:
    item_id: int
    day: date
    headline: str
    snippet: str


@dataclass(frozen=True)
class PublicThreadContext:
    """Everything the thread writer may see. Public information only."""

    company: str
    chapters: tuple[Chapter, ...]  # oldest first


SYSTEM = """You connect a company's recent news stories, given oldest first, into "the story so far" for a beginner investor.
Rules:
- "so_far": 2-4 short sentences, in date order, using ONLY facts in the stories. Mention when things happened in words the stories support ("on 5 December", "later that week" only if the dates show it).
- Never link events as cause and effect unless a story says so. Two events close together are just two events: write "Separately, ..." or "Later, ...".
- Copy numbers exactly as written; never add numbers, names or reasons that aren't in the stories.
- Keep plans, reports and talks as plans, reports and talks.
- If some stories are about something else (the company is only mentioned in passing), leave them out.
- Tell the events; don't comment on the stories themselves ("the stories don't say...").
- "open_question": one neutral question the stories leave open, or "" if none.
- Never give buy/sell/hold advice, price targets, or predictions about the share price."""

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "so_far": {"type": "ARRAY", "items": {"type": "STRING"}},
        "open_question": {"type": "STRING"},
    },
    "required": ["so_far", "open_question"],
}


def source_text(ctx: PublicThreadContext) -> str:
    return "\n\n".join(
        f"STORY {i + 1} ({c.day.day} {c.day:%B %Y}): {c.headline}\n{c.snippet or ''}".strip()
        for i, c in enumerate(ctx.chapters)
    )


def build_prompt(ctx: PublicThreadContext) -> str:
    return f"COMPANY: {ctx.company}\n\n{source_text(ctx)}"


def write_thread(conn, ctx: PublicThreadContext, *, subject: str | None = None,
                 eval_run: str | None = None) -> tuple[dict, dict]:
    res = generate(conn, Call(
        feature="story_thread",
        system=SYSTEM,
        prompt=build_prompt(ctx),
        json_schema=SCHEMA,
        subject=subject,
        eval_run=eval_run,
        send_to_cloud_ok=True,  # PublicThreadContext holds only public text
    ))
    data = res.data if isinstance(res.data, dict) else {}
    said = [s.strip() for s in data.get("so_far", []) if isinstance(s, str) and s.strip()]
    question = (data.get("open_question") or "").strip()
    source = source_text(ctx)

    # Drop advice/predictions before checking; then each sentence against all the stories.
    said = [s for s in said if not BANNED.search(s) and not _META.search(s)]
    ok = check_claims(conn, source, said, feature="verify_thread", subject=subject, eval_run=eval_run)
    kept = [s for s, v in zip(said, ok, strict=True) if v and numbers_grounded(s, source)]
    if question and BANNED.search(question):
        question = ""

    content = {"so_far": kept, "open_question": question or None}
    metrics = {
        "raw": said,
        "faithful_raw": (sum(ok) / len(ok)) if ok else 1.0,
        "dropped": len(said) - len(kept),
        "usable": len(kept) > 0,
        "trace_id": res.trace_id,
        "model": res.model,
    }
    return content, metrics
