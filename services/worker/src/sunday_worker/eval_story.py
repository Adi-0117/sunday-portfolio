"""Story card eval: numbers grounded (code), banned phrases (code), faithfulness (judge)."""

from __future__ import annotations

import json
import re
import statistics
from datetime import datetime
from pathlib import Path

from .llm import JUDGE_MODEL, LLMError
from .story import PublicStoryContext, write_card
from .verify import check_claims


def run_eval(conn, cases_path: Path, results_dir: Path, model: str | None = None) -> dict:
    cases = json.loads(cases_path.read_text("utf-8"))["cases"]
    run = datetime.now().strftime("stories-%Y%m%d-%H%M%S")
    rows = []
    for i, c in enumerate(cases):
        row: dict = {"case": i, "headline": c["headline"][:60]}
        ctx = PublicStoryContext(c["headline"], c["snippet"], "eval", tuple(c["companies"]))
        try:
            content, m = write_card(conn, ctx, subject=f"eval-{i}", model=model, eval_run=run)
            row.update(numbers_grounded=m["numbers_grounded"], banned=len(m["banned"]),
                       latency_ms=m["latency_ms"], model_version=m["model_version"],
                       what_happened=content.get("what_happened", ""))
        except (LLMError, OSError) as e:
            row["error"] = f"{type(e).__name__}: {e}"[:160]
            rows.append(row)
            print("  " + json.dumps(row))
            continue
        row["raw_faithfulness"] = m["verified_rate"]
        row["dropped"] = len(m["dropped_claims"])
        claims = [s for s in re.split(r"(?<=[.!?])\s+", row["what_happened"]) if s.strip()]
        try:
            ok = check_claims(conn, f"{c['headline']}\n{c['snippet']}", claims, feature="eval_judge",
                              subject=f"eval-{i}", eval_run=run)
            row["faithfulness"] = sum(ok) / len(ok) if ok else None
        except LLMError as e:
            row["faithfulness"] = None
            row["judge_error"] = str(e)[:120]
        rows.append(row)
        print("  " + json.dumps(row, ensure_ascii=False))

    ok = [r for r in rows if "error" not in r]

    def avg(k):
        vals = [float(r[k]) for r in ok if r.get(k) is not None]
        return round(statistics.mean(vals), 3) if vals else None

    summary = {
        "run": run, "generator": model or "default", "judge": JUDGE_MODEL,
        "cases": len(rows), "errors": len(rows) - len(ok),
        "numbers_grounded": avg("numbers_grounded"), "faithfulness": avg("faithfulness"),
        "raw_faithfulness": avg("raw_faithfulness"),
        "banned_total": sum(r.get("banned", 0) for r in ok),
        "median_latency_ms": statistics.median([r["latency_ms"] for r in ok]) if ok else None,
        "cost_usd": _run_cost(conn, run), "rows": rows,
    }
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / f"{run}.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n",
                                            "utf-8", newline="\n")
    return summary


def _run_cost(conn, run: str) -> float:
    """Real spend of this eval run (generator + judge), from the traces."""
    cur = conn.cursor()
    cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE eval_run = %s", (run,))
    return round(float(cur.fetchone()[0]), 6)
