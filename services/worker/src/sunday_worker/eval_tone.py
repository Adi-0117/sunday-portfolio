"""Tone eval: stance accuracy against hand labels, quote grounding, claim-check pass rate."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from .tone import STANCE_ORDER, analyse


def close(got: str, want: str) -> bool:
    """Same stance, or a neighbouring one (positive~steady, steady~cautious, cautious~negative)."""
    if got == want:
        return True
    if "not_discussed" in (got, want):
        return False
    return abs(STANCE_ORDER[got] - STANCE_ORDER[want]) == 1


def run_eval(conn, cases_path: Path, results_dir: Path) -> dict:
    cases = json.loads(cases_path.read_text("utf-8"))["cases"]
    run = datetime.now().strftime("tone-%Y%m%d-%H%M%S")
    rows, exact, near, total, silent_ok, silent_n, labelled, kept = [], 0, 0, 0, 0, 0, 0, 0
    for c in cases:
        out = analyse(conn, c["text"], subject=c["id"], eval_run=run)
        got = out["labelled"]
        marks = []
        for topic, want in c["expected"].items():
            g = got.get(topic, "not_discussed")
            if want == "not_discussed":
                silent_n += 1
                silent_ok += g == want
            else:
                total += 1
                exact += g == want
                near += close(g, want)
            marks.append(f"{topic}:{g}{'' if g == want else f'(want {want})'}")
        discussed = sum(1 for s in got.values() if s != "not_discussed")
        labelled += discussed
        kept += len(out["topics"])
        rows.append({"id": c["id"], "labelled": got, "shown": out["topics"], "dropped": out["dropped"],
                     "caution_per_1k": out["caution_per_1k"]})
        print(f"  {c['id']:24} " + "  ".join(marks) + f"   [shown {len(out['topics'])}/{discussed}]")

    cur = conn.cursor()
    cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE eval_run = %s", (run,))
    cost = float(cur.fetchone()[0])
    summary = {
        "run": run, "cases": len(cases),
        "stance_exact": round(exact / total, 3), "stance_within_one": round(near / total, 3),
        "not_discussed_correct": round(silent_ok / silent_n, 3) if silent_n else None,
        "shown_after_checks": round(kept / labelled, 3) if labelled else None,
        "cost_usd": round(cost, 4), "rows": rows,
    }
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / f"{run}.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", "utf-8",
                                            newline="\n")
    return summary
