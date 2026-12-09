"""Earnings-call tone tracking, quarter over quarter.

Per transcript, Claude Haiku labels management's stance on a fixed set of topics, each
backed by a verbatim quote. Two gates before anything is stored or shown:
  1. the quote must really be in the transcript (`quote_found`), and
  2. the claim checker, reading the whole transcript, must agree with the stance and summary.
A second, AI-free signal: caution words per 1,000 words, counted locally.

This describes how management sounded. It is not a forecast and not advice.
"""

from __future__ import annotations

import json
import re
from itertools import pairwise

from .explain import quote_found
from .llm import DEFAULT_MODEL, Call, generate
from .verify import check_claims

TOPICS = ["demand", "margins", "outlook", "costs", "expansion", "risks"]
TOPIC_HELP = {
    "demand": "orders, volumes, customer demand, loan or deposit growth",
    "margins": "profitability, margins, pricing power",
    "outlook": "guidance and what management expects for coming quarters",
    "costs": "input costs, inflation, wages, credit costs",
    "expansion": "new capacity, capex, new products, new markets",
    "risks": "risks, headwinds or uncertainties management raised",
}
STANCES = ["positive", "steady", "cautious", "negative", "not_discussed"]
STANCE_ORDER = {"negative": 0, "cautious": 1, "steady": 2, "positive": 3}
MAX_WORDS = 40_000  # ~55k tokens, about $0.006 of Haiku input per transcript

SYSTEM = f"""You read an earnings-call transcript and describe how management sounded on each topic.
Topics: {"; ".join(f"{t} ({h})" for t, h in TOPIC_HELP.items())}.
Stance per topic: positive (confident, improving), steady (stable, in line), cautious (hedged,
watchful, some pressure), negative (clearly worse, warnings), not_discussed (not covered).
For every topic except not_discussed:
- quote: one sentence copied EXACTLY from the transcript (at most 40 words) that shows the stance.
  Prefer management's words over analysts' questions.
- summary: at most 20 words in plain English making ONE point: the point the quote shows.
  No extra facts or numbers from elsewhere in the call.
Describe tone only. No forecasts, price views or advice."""

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "topics": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "topic": {"type": "STRING", "enum": TOPICS},
                    "stance": {"type": "STRING", "enum": STANCES},
                    "summary": {"type": "STRING"},
                    "quote": {"type": "STRING"},
                },
                "required": ["topic", "stance", "summary", "quote"],
            },
        }
    },
    "required": ["topics"],
}

CAUTION = re.compile(
    r"\b(headwinds?|challeng\w*|uncertain\w*|cautious\w*|pressures?|subdued|muted|soft(er|ness)?|"
    r"slowdown|slow(er|ing)?|volatil\w*|difficult\w*|weak(er|ness)?|stress(ed)?|decline[sd]?)\b",
    re.IGNORECASE,
)


def caution_per_1k(text: str) -> float:
    words = len(text.split())
    return round(1000 * len(CAUTION.findall(text)) / words, 2) if words else 0.0


def analyse(conn, text: str, *, subject: str | None, eval_run: str | None = None,
            model: str = DEFAULT_MODEL) -> dict:
    """Label, then gate. Returns {"topics": [...kept...], "dropped": n, "caution_per_1k": x}."""
    words = text.split()
    body = " ".join(words[:MAX_WORDS]) if len(words) > MAX_WORDS else text
    res = generate(conn, Call(
        feature="call_tone", system=SYSTEM, json_schema=SCHEMA, model=model,
        prompt=f"TRANSCRIPT:\n<<<\n{body}\n>>>", temperature=0.0,
        subject=subject, eval_run=eval_run, send_to_cloud_ok=True,  # public transcripts only
    ))
    raw = (res.data or {}).get("topics", []) if isinstance(res.data, dict) else []
    seen, labelled = set(), []
    for t in raw:
        if t.get("topic") in TOPICS and t["topic"] not in seen and t.get("stance") in STANCES:
            seen.add(t["topic"])
            labelled.append(t)
    discussed = [t for t in labelled if t["stance"] != "not_discussed"]
    grounded = [t for t in discussed if quote_found(t.get("quote", ""), body)]
    kept = []
    if grounded:
        # The whole call: a stance is a judgement about what management said, not one sentence.
        # (A window around the quote was too narrow: it rejected fair points made nearby.)
        source = body
        claims = [f'On {t["topic"]}, management sounded {t["stance"]}: {t["summary"]}' for t in grounded]
        ok = check_claims(conn, source, claims, feature="verify_tone", subject=subject, eval_run=eval_run)
        kept = [
            {k: t[k] for k in ("topic", "stance", "summary", "quote")}
            for t, good in zip(grounded, ok, strict=True) if good
        ]
    return {
        "topics": kept,
        "labelled": {t["topic"]: t["stance"] for t in labelled},  # raw labels, for the eval
        "dropped": len(discussed) - len(kept),
        "caution_per_1k": caution_per_1k(body),
        "model": res.model,
    }


def period_key(period: str | None) -> tuple[int, int]:
    """'Q2 FY27' -> (27, 2); 'FY26' -> (26, 5) so the annual sorts after Q4. Unknown sorts first."""
    m = re.match(r"(?:Q([1-4]) )?FY(\d{2})$", period or "")
    if not m:
        return (0, 0)
    return (int(m.group(2)), int(m.group(1)) if m.group(1) else 5)


def changes(calls: list[dict]) -> list[dict]:
    """Quarter-over-quarter shifts per topic, from stored tone rows (no AI).

    calls: [{"period", "topics": [{"topic", "stance", "quote"}], "caution_per_1k"}], any order.
    Returns one entry per consecutive pair: {"from", "to", "shifts": [...], "caution": (a, b)}.
    """
    ordered = sorted(calls, key=lambda c: period_key(c["period"]))
    out = []
    for prev, cur in pairwise(ordered):
        a = {t["topic"]: t for t in prev["topics"]}
        b = {t["topic"]: t for t in cur["topics"]}
        shifts = []
        for topic in TOPICS:
            if topic in a and topic in b and a[topic]["stance"] != b[topic]["stance"]:
                d = STANCE_ORDER[b[topic]["stance"]] - STANCE_ORDER[a[topic]["stance"]]
                shifts.append({
                    "topic": topic, "was": a[topic]["stance"], "now": b[topic]["stance"],
                    "direction": "warmer" if d > 0 else "cooler",
                    "was_quote": a[topic]["quote"], "now_quote": b[topic]["quote"],
                })
        out.append({"from": prev["period"], "to": cur["period"], "shifts": shifts,
                    "caution": (prev["caution_per_1k"], cur["caution_per_1k"])})
    return out


def store(conn, document_id: int, isin: str | None, period: str | None, result: dict) -> None:
    with conn.transaction():
        conn.execute(
            """
            INSERT INTO transcript_tones (document_id, company_isin, period, model, topics, dropped, caution_per_1k)
            VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s)
            ON CONFLICT (document_id) DO UPDATE SET model = EXCLUDED.model, topics = EXCLUDED.topics,
              dropped = EXCLUDED.dropped, caution_per_1k = EXCLUDED.caution_per_1k, created_at = now()
            """,
            (document_id, isin, period, result["model"], json.dumps(result["topics"]),
             result["dropped"], result["caution_per_1k"]),
        )
