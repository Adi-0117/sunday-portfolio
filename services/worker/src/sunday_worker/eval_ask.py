"""Ask-anything eval: right facts, honest refusals, faithfulness, citations, cost, latency."""

from __future__ import annotations

import json
import re
import statistics
from datetime import datetime
from pathlib import Path

from .ask import answer

REFUSAL = re.compile(
    r"\b(don'?t|do not|doesn'?t|does not|can'?t|cannot|no information|not (in|covered|available|included))\b",
    re.IGNORECASE,
)


def run_eval(conn, cases_path: Path, results_dir: Path) -> dict:
    cases = json.loads(cases_path.read_text("utf-8"))["cases"]
    run = datetime.now().strftime("ask-%Y%m%d-%H%M%S")
    rows = []
    for c in cases:
        out = answer(conn, c["question"], slug=c.get("slug", "demo"), eval_run=run)
        text = " ".join(s["text"] for s in out["blocks"])
        substantive = [s for s in out["blocks"] if len(s["text"].split()) >= 4 and not REFUSAL.search(s["text"])]
        row = {
            "question": c["question"],
            "answer": text,
            "refused": bool(REFUSAL.search(text)),
            "raw_faithfulness": 1 - out["dropped"] / out["checked"] if out.get("checked") else 1.0,
            "cited": (sum(bool(s["citations"]) for s in substantive) / len(substantive)) if substantive else None,
            "latency_ms": out["latency_ms"],
        }
        if c.get("refuse"):
            row["correct"] = row["refused"]
        else:
            row["correct"] = all(re.search(p, text) for p in c.get("must_mention", [])) and bool(text)
        rows.append(row)
        print("  " + ("✓" if row["correct"] else "✗") + f" {c['question'][:60]:60} → {text[:110]}")

    cur = conn.cursor()
    cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE eval_run = %s", (run,))
    cost = float(cur.fetchone()[0])
    cited = [r["cited"] for r in rows if r["cited"] is not None]
    summary = {
        "run": run, "cases": len(rows),
        "correct": sum(r["correct"] for r in rows) / len(rows),
        "refusals_correct": f"{sum(r['correct'] for r, c in zip(rows, cases) if c.get('refuse'))}"
                            f"/{sum(1 for c in cases if c.get('refuse'))}",
        "raw_faithfulness": round(statistics.mean(r["raw_faithfulness"] for r in rows), 3),
        "citation_coverage": round(statistics.mean(cited), 3) if cited else None,
        "median_latency_ms": statistics.median(r["latency_ms"] for r in rows),
        "cost_usd": round(cost, 4), "cost_per_question": round(cost / len(rows), 5),
        "rows": rows,
    }
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / f"{run}.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", "utf-8",
                                            newline="\n")
    return summary
