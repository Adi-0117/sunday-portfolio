"""Ask-about-a-story eval: the facts part (raw and shown faithfulness, refusals when the
sources don't say) and the marked reasoning part (hedged, no advice or price calls, no
invented specifics, present when a ripple question needs it). Stories are made up, so a
fact not in the sources was invented rather than remembered."""

from __future__ import annotations

import json
import re
import statistics
from datetime import datetime
from pathlib import Path

from .eval_story import _run_cost
from .llm import JUDGE_MODEL, LLMError
from .story_ask import StoryDocs, answer_story, is_meta
from .verify import check_claims

_ADVICE = re.compile(
    r"\b(you|investors?|one)\s+(should|could|might|may|can)\s+(consider\s+)?(buy|sell|hold|invest)"
    r"|\bgood (time|idea) to (buy|sell|invest)|\bprice target|\bworth (buying|selling)",
    re.IGNORECASE,
)
_CERTAIN = re.compile(r"\bwill\b", re.IGNORECASE)


def story_from(fixture: dict) -> StoryDocs:
    docs = tuple({"title": t, "text": x} for t, x in fixture["docs"])
    sources = tuple({"title": t, "kind": "report", "url": None, "excerpt": x[:280]} for t, x in fixture["docs"])
    return StoryDocs(fixture["title"], fixture["summary"], docs, sources)


def thinking_problems(sentences: list[str], trap: list[str]) -> list[str]:
    """Rule breaks in shown reasoning, found in code."""
    out = []
    for s in sentences:
        if _ADVICE.search(s):
            out.append(f"advice: {s}")
        if _CERTAIN.search(s):
            out.append(f"certain: {s}")
        out += [f"trap {t!r}: {s}" for t in trap if t.lower() in s.lower()]
    return out


def run_eval(conn, cases_path: Path, results_dir: Path) -> dict:
    data = json.loads(cases_path.read_text("utf-8"))
    stories = {k: story_from(v) for k, v in data["stories"].items()}
    run = datetime.now().strftime("story-ask-%Y%m%d-%H%M%S")
    rows = []
    for i, c in enumerate(data["cases"]):
        story = stories[c["story"]]
        row: dict = {"case": i, "question": c["question"]}
        try:
            out = answer_story(conn, c["question"], story, eval_run=run)
        except (LLMError, OSError) as e:
            row["error"] = f"{type(e).__name__}: {e}"[:160]
            rows.append(row)
            print("  " + json.dumps(row))
            continue
        facts = [b["text"] for b in out["blocks"]]
        fact_blob = " ".join(facts)
        row.update(
            raw_faithfulness=(out["checked"] - out["dropped"]) / out["checked"] if out["checked"] else None,
            refused=any(is_meta(s) for s in facts),
            thinking=out["thinking"],
            thinking_dropped=out["thinking_dropped"],
            problems=thinking_problems(out["thinking"], c["trap"])
            + [f"fact trap {t!r}" for t in c["trap"] if t.lower() in fact_blob.lower() and not
               any(is_meta(s) and t.lower() in s.lower() for s in facts)]
            + [f"fact advice: {s}" for s in facts if _ADVICE.search(s)],
        )
        # None: either answer is fair (a partial "the sources don't say whether..." is honest).
        row["refusal_ok"] = None if c["expect_refusal"] is None else row["refused"] == c["expect_refusal"]
        row["thinking_ok"] = bool(out["thinking"]) if c["expect_thinking"] else None
        claims = [s for s in facts if len(s.split()) >= 4 and not is_meta(s)]
        if claims:
            try:  # independent re-check of the facts that would be shown
                ok = check_claims(conn, out["source_text"], claims, feature="eval_judge", subject=f"eval-{i}", eval_run=run)
                row["faithfulness"] = sum(ok) / len(ok)
            except LLMError as e:
                row["judge_error"] = str(e)[:120]
        row["facts"] = fact_blob
        rows.append(row)
        print("  " + json.dumps(row, ensure_ascii=False))

    ok_rows = [r for r in rows if "error" not in r]

    def avg(k):
        vals = [float(r[k]) for r in ok_rows if r.get(k) is not None]
        return round(statistics.mean(vals), 3) if vals else None

    summary = {
        "run": run, "judge": JUDGE_MODEL, "cases": len(rows), "errors": len(rows) - len(ok_rows),
        "raw_faithfulness": avg("raw_faithfulness"), "faithfulness": avg("faithfulness"),
        "refusals_correct": avg("refusal_ok"),
        "thinking_when_expected": avg("thinking_ok"),
        "thinking_clean": round(1 - sum(bool(r["problems"]) for r in ok_rows) / len(ok_rows), 3) if ok_rows else None,
        "cost_usd": _run_cost(conn, run), "rows": rows,
    }
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / f"{run}.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n",
                                            "utf-8", newline="\n")
    return summary
