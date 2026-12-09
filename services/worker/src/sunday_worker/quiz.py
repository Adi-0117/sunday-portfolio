"""Weekly news quiz: one multiple-choice question per story, written from public text only.

Source for a question = the story's headline + feed snippet (the same text its card came
from). The model writes a question, the right answer, three wrong answers and a one-line
explanation, each answer also as a full sentence so it can be checked.

A question is kept only if the claim checker says:
  - the right answer's sentence IS supported by the story,
  - every wrong answer's sentence is NOT supported (so there's exactly one defensible answer),
  - the explanation IS supported.
Anything else is dropped, never shown. No advice or price talk (same filter as the cards).
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import date, timedelta

from .explain import BANNED
from .llm import Call, generate
from .verify import check_claims

SYSTEM = """You write one multiple-choice quiz question about a news story for a beginner investor, to check they understood what happened.
Rules:
- Use ONLY facts in the HEADLINE and SUMMARY. The right answer must be stated there plainly.
- Ask about what happened (who, what, how much, what kind of event), not about opinions or what may happen next.
- Three wrong answers: plausible, same type and length as the right one, but clearly NOT what the story says. Don't make a wrong answer that is also partly true, and never reuse another true fact or number from the story as a wrong answer.
- Each answer also as a full "claim" sentence that stands alone, e.g. option "Rs 500 crore" -> claim "The company won an order worth Rs 500 crore."
- "explanation": one sentence saying why the right answer is right, using only the story.
- Keep plans as plans: "plans to raise" is not "raised".
- Never mention share-price moves to come, targets, or whether to buy, sell or hold."""

_ANSWER = {
    "type": "OBJECT",
    "properties": {"option": {"type": "STRING"}, "claim": {"type": "STRING"}},
    "required": ["option", "claim"],
}

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "question": {"type": "STRING"},
        "right": _ANSWER,
        "wrong": {"type": "ARRAY", "items": _ANSWER},
        "explanation": {"type": "STRING"},
    },
    "required": ["question", "right", "wrong", "explanation"],
}


@dataclass(frozen=True)
class PublicQuizStory:
    """Everything the quiz writer may see. Public information only."""

    item_id: int
    headline: str
    snippet: str


def week_of(d: date) -> date:
    """Monday of d's week."""
    return d - timedelta(days=d.weekday())


def answer_slot(item_id: int, week: date) -> int:
    """Where the right answer goes (0-3): fixed per question, spread evenly, not always 'A'."""
    h = hashlib.sha256(f"{week.isoformat()}:{item_id}".encode()).digest()
    return h[0] % 4


def place(right: str, wrong: list[str], slot: int) -> list[str]:
    opts = list(wrong[:3])
    opts.insert(slot, right)
    return opts


def banned_in(q: dict) -> list[str]:
    texts = [q.get("question", ""), q.get("explanation", ""), q.get("right", {}).get("option", "")]
    texts += [w.get("option", "") for w in q.get("wrong", [])]
    return [m.group(0) for t in texts for m in BANNED.finditer(t or "")]


def write_question(conn, story: PublicQuizStory, week: date, *, eval_run: str | None = None) -> dict:
    """Returns {"kept": bool, "why": str, "question"?, "options"?, "answer_index"?, "explanation"?}."""
    subject = f"news:{story.item_id}"
    source = f"{story.headline}\n{story.snippet}".strip()
    res = generate(conn, Call(
        feature="quiz_question",
        system=SYSTEM,
        prompt=f"HEADLINE: {story.headline}\nSUMMARY: {story.snippet or '(none)'}",
        json_schema=SCHEMA,
        subject=subject,
        eval_run=eval_run,
        send_to_cloud_ok=True,  # PublicQuizStory holds only public text
    ))
    q = res.data if isinstance(res.data, dict) else {}
    wrong = [w for w in q.get("wrong", []) if w.get("option") and w.get("claim")]
    right = q.get("right") or {}
    out: dict = {"kept": False, "raw": q, "trace_id": res.trace_id, "model": res.model}
    if not (q.get("question") and right.get("option") and right.get("claim") and len(wrong) >= 3):
        out["why"] = "incomplete"
        return out
    wrong = wrong[:3]
    if bad := banned_in(q):
        out["why"] = f"banned: {bad}"
        return out
    options = [right["option"], *(w["option"] for w in wrong)]
    if len({o.strip().lower() for o in options}) < 4:
        out["why"] = "duplicate options"
        return out

    claims = [right["claim"], *(w["claim"] for w in wrong), q.get("explanation", "")]
    v = check_claims(conn, source, claims, feature="verify_quiz", subject=subject, eval_run=eval_run)
    out["verdicts"] = v
    if not v[0]:
        out["why"] = "right answer not in the story"
    elif any(v[1:4]):
        out["why"] = "a wrong answer is also supported"
    elif not v[4]:
        out["why"] = "explanation not supported"
    else:
        slot = answer_slot(story.item_id, week)
        out.update(kept=True, why="ok", question=q["question"].strip(),
                   options=place(right["option"], [w["option"] for w in wrong], slot),
                   answer_index=slot, explanation=q["explanation"].strip())
    return out


def store(conn, story: PublicQuizStory, week: date, q: dict) -> None:
    import json

    conn.execute(
        """
        INSERT INTO quiz_questions (week, item_id, question, options, answer_index, explanation, model)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (week, item_id) DO UPDATE SET question = excluded.question,
          options = excluded.options, answer_index = excluded.answer_index,
          explanation = excluded.explanation, model = excluded.model, created_at = now()
        """,
        (week, story.item_id, q["question"], json.dumps(q["options"], ensure_ascii=False),
         q["answer_index"], q["explanation"], q["model"]),
    )
