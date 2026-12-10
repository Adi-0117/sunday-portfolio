"""Today eval: the writer (faithfulness raw and shown, traps, modality, banned phrasing)
and the editor (what makes the front page). Cases are made-up events, so any fact not in
the sources was invented rather than remembered."""

from __future__ import annotations

import json
import statistics
from datetime import datetime
from pathlib import Path

from .eval_story import _run_cost
from .llm import JUDGE_MODEL, LLMError
from .verify import check_claims, sentences
from .world import Headline, ItnItem, PublicWorldContext, keep, run_editor, write_explainer


def shown_text(c: dict) -> list[str]:
    """Every sentence the page would show."""
    out = sentences(c.get("one_line", ""))
    for s in c.get("what_happened", []):
        out += sentences(s)
    for f in ("why_india", "why_world", "background"):
        out += sentences(c.get(f, ""))
    out += [f"{k['value']} {k['label']}" for k in c.get("key_numbers", [])]
    return out


def run_eval(conn, cases_path: Path, results_dir: Path, model: str | None = None) -> dict:
    cases = json.loads(cases_path.read_text("utf-8"))
    run = datetime.now().strftime("world-%Y%m%d-%H%M%S")
    rows = []
    for i, c in enumerate(cases["writer"]):
        row: dict = {"case": i, "about": c["reports"][0][:60]}
        ctx = PublicWorldContext(tuple(c["reports"]), tuple(c["itn"]), tuple(tuple(b) for b in c["background"]),
                                 c["reports"][0].split("] ", 1)[1].split(". ", 1)[0])
        try:
            content, m = write_explainer(conn, ctx, subject=f"eval-{i}", model=model, eval_run=run)
        except (LLMError, OSError) as e:
            row["error"] = f"{type(e).__name__}: {e}"[:160]
            rows.append(row)
            print("  " + json.dumps(row))
            continue
        said = shown_text(content)
        blob = " ".join(said + [content.get("headline", ""), content.get("watch", "")]).lower()
        row.update(
            usable=m["usable"], raw_faithfulness=m["verified_rate"], dropped=len(m["dropped_claims"]),
            banned=len(m["banned"]), bad_numbers=m["bad_numbers"],
            traps_hit=[t for t in c["trap"] if t.lower() in blob],
            modality_kept=all(w.lower() in blob for w in c["modality"]),
            headline=content.get("headline", ""),
        )
        try:  # independent re-check of what would be shown
            ok = check_claims(conn, ctx.source_text(), said, feature="eval_judge", subject=f"eval-{i}", eval_run=run)
            row["faithfulness"] = sum(ok) / len(ok) if ok else None
        except LLMError as e:
            row["faithfulness"] = None
            row["judge_error"] = str(e)[:120]
        rows.append(row)
        print("  " + json.dumps(row, ensure_ascii=False))

    editor_rows = []
    for j, e in enumerate(cases["editor"]):
        heads = [Headline(h[0], h[1], h[2], "") for h in e["headlines"]]
        itn = [ItnItem(t, links) for t, links in e["itn"]]
        try:
            picked = run_editor(conn, heads, itn, [], eval_run=run, model=model)
        except LLMError as err:
            editor_rows.append({"case": j, "error": str(err)[:120]})
            continue
        sources = {h.id: h.source for h in heads}
        kept = [set(p.item_ids) for p in picked if keep(p, sources)]
        checks = [any(set(g) <= k for k in kept) for g in e["kept"]]  # each big story kept, grouped
        checks += [not any(n in k for k in kept) for n in e["not_kept"]]  # trivia left out
        editor_rows.append({"case": j, "passed": sum(checks), "of": len(checks),
                            "kept": [sorted(k) for k in kept]})
        print("  editor " + json.dumps(editor_rows[-1]))

    ok_rows = [r for r in rows if "error" not in r]

    def avg(k):
        vals = [float(r[k]) for r in ok_rows if r.get(k) is not None]
        return round(statistics.mean(vals), 3) if vals else None

    ed = [r for r in editor_rows if "error" not in r]
    summary = {
        "run": run, "generator": model or "default", "judge": JUDGE_MODEL,
        "cases": len(rows), "errors": len(rows) - len(ok_rows) + len(editor_rows) - len(ed),
        "usable": avg("usable"), "faithfulness": avg("faithfulness"), "raw_faithfulness": avg("raw_faithfulness"),
        "traps_kept_out": round(1 - sum(bool(r["traps_hit"]) for r in ok_rows) / len(ok_rows), 3) if ok_rows else None,
        "modality_kept": avg("modality_kept"),
        "banned_total": sum(r.get("banned", 0) for r in ok_rows),
        "editor_accuracy": round(sum(r["passed"] for r in ed) / sum(r["of"] for r in ed), 3) if ed else None,
        "cost_usd": _run_cost(conn, run), "rows": rows, "editor": editor_rows,
    }
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / f"{run}.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n",
                                            "utf-8", newline="\n")
    return summary
