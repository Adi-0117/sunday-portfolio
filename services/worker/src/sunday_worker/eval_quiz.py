"""Quiz eval: how many questions survive the checks, and are the survivors sound?

Raw = what the model wrote, before checks; shown = what survives. For each case we record:
  - right_supported / wrongs_unsupported: the checker's verdicts on the raw question
  - numbers_ok: every number in the right answer appears in the story (code check, no AI)
  - kept: passed every check, so it would be shown
"""

from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path

from .quiz import PublicQuizStory, write_question
from .story import numbers_in


def run_eval(conn, cases_path: Path, results_dir: Path) -> dict:
    cases = json.loads(cases_path.read_text("utf-8"))["cases"]
    run = datetime.now().strftime("quiz-%Y%m%d-%H%M%S")
    week = date(2026, 12, 7)
    rows = []
    for i, c in enumerate(cases):
        story = PublicQuizStory(item_id=-(i + 1), headline=c["headline"], snippet=c["snippet"])
        out = write_question(conn, story, week, eval_run=run)
        raw = out.get("raw") or {}
        v = out.get("verdicts") or []
        right = (raw.get("right") or {}).get("option", "")
        row = {
            "id": c["id"], "kept": out["kept"], "why": out["why"],
            "right_supported": bool(v and v[0]),
            "wrongs_unsupported": bool(v) and not any(v[1:4]),
            "numbers_ok": numbers_in(right) <= numbers_in(f"{c['headline']} {c['snippet']}"),
            "banned": out["why"].startswith("banned"),
            "question": raw.get("question"), "right": right,
            "wrong": [w.get("option") for w in raw.get("wrong", [])],
        }
        rows.append(row)
        mark = "kept " if row["kept"] else "DROP "
        print(f"  {mark}{c['id']:22} {row['why']:34} Q: {row['question']}")

    def rate(key: str, of: list[dict]) -> float | None:
        return round(sum(r[key] for r in of) / len(of), 3) if of else None

    kept = [r for r in rows if r["kept"]]
    cur = conn.cursor()
    cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE eval_run = %s", (run,))
    summary = {
        "run": run, "cases": len(rows),
        "kept_rate": rate("kept", rows),
        "raw_right_supported": rate("right_supported", rows),
        "raw_wrongs_unsupported": rate("wrongs_unsupported", rows),
        "raw_numbers_ok": rate("numbers_ok", rows),
        "shown_numbers_ok": rate("numbers_ok", kept),
        "banned": sum(r["banned"] for r in rows),
        "cost_usd": round(float(cur.fetchone()[0]), 4),
        "rows": rows,
    }
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / f"{run}.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", "utf-8",
                                            newline="\n")
    return summary
