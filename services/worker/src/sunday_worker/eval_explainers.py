"""Eval for company explainers: deterministic checks + an LLM judge from another model family.

Metrics per case:
  grounded_rate   share of evidence quotes found verbatim in the source (code-checked)
  must_mention    required facts present in summary/business (regex, code-checked)
  banned          advice/prediction phrases (code-checked; must be zero)
  faithfulness    share of claims the judge marks SUPPORTED by the source
  latency, tokens from the trace
"""

from __future__ import annotations

import json
import re
import statistics
import time
from datetime import datetime
from pathlib import Path

from .explain import PublicCompanyContext, explain, fetch_article_text
from .llm import JUDGE_MODEL, Call, LLMError, generate

JUDGE_SYSTEM = """You are a strict fact-checker. For each CLAIM, decide whether the SOURCE supports it.
SUPPORTED: the source states it or it follows directly. UNSUPPORTED: not in the source, or contradicts it.
Judge only against the SOURCE, not your own knowledge."""

JUDGE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "verdicts": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "claim_id": {"type": "INTEGER"},
                    "verdict": {"type": "STRING", "enum": ["SUPPORTED", "UNSUPPORTED"]},
                },
                "required": ["claim_id", "verdict"],
            },
        }
    },
    "required": ["verdicts"],
}


def claims_of(content: dict) -> list[str]:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", content.get("summary", "")) if s.strip()]
    return sentences + [b["point"] for b in content.get("business", [])] + [
        f"Compared with {p['name']}: {p['relation']}" for p in content.get("peers", [])
    ]


def judge(conn, claims: list[str], source: str, run: str, subject: str) -> float | None:
    if not claims:
        return None
    listing = "\n".join(f"{i}. {c}" for i, c in enumerate(claims))
    res = generate(conn, Call(
        feature="eval_judge", system=JUDGE_SYSTEM, model=JUDGE_MODEL, json_schema=JUDGE_SCHEMA,
        prompt=f"SOURCE:\n<<<\n{source}\n>>>\n\nCLAIMS:\n{listing}", temperature=0.0,
        subject=subject, eval_run=run, send_to_cloud_ok=True,
    ))
    verdicts = (res.data or {}).get("verdicts", []) if isinstance(res.data, dict) else []
    by_id = {v.get("claim_id"): v.get("verdict") for v in verdicts}
    return sum(by_id.get(i) == "SUPPORTED" for i in range(len(claims))) / len(claims)


def run_eval(conn, cases_path: Path, results_dir: Path, model: str | None = None) -> dict:
    cases = json.loads(cases_path.read_text("utf-8"))["cases"]
    run = datetime.now().strftime("explainers-%Y%m%d-%H%M%S")
    rows = []
    for c in cases:
        row: dict = {"name": c["name"]}
        try:
            source = fetch_article_text(c["wiki_title"])
            ctx = PublicCompanyContext(c["name"], c.get("industry"), c["wiki_title"], source,
                                       f"https://en.wikipedia.org/wiki/{c['wiki_title'].replace(' ', '_')}")
            content, m = explain(conn, ctx, subject=c["name"], model=model, eval_run=run)
            text = " ".join([content.get("summary", "")] + [b["point"] for b in content.get("business", [])])
            row.update(
                grounded_rate=m["grounded_rate"],
                specific_peer_rate=m["specific_peer_rate"],
                must_mention=sum(bool(re.search(p, text, re.IGNORECASE)) for p in c["must_mention"])
                / len(c["must_mention"]),
                banned=len(m["banned"]),
                latency_ms=m["latency_ms"],
                output_tokens=m["output_tokens"],
                model_version=m["model_version"],
            )
        except (LLMError, OSError) as e:  # OSError: timeouts and network errors
            row["error"] = f"{type(e).__name__}: {e}"[:200]
        if "error" not in row:
            # A judge failure (e.g. the judge model is overloaded) blanks only the judge score.
            time.sleep(4)  # free-tier pacing
            try:
                row["faithfulness"] = judge(conn, claims_of(content), source, run, c["name"])
            except LLMError as e:
                row["faithfulness"] = None
                row["judge_error"] = str(e)[:120]
        rows.append(row)
        print("  " + json.dumps(row, default=str))
        time.sleep(4)

    ok = [r for r in rows if "error" not in r]

    def avg(k):
        vals = [r[k] for r in ok if r.get(k) is not None]
        return round(statistics.mean(vals), 3) if vals else None

    summary = {
        "run": run,
        "generator": model or "default",
        "judge": JUDGE_MODEL,
        "cases": len(rows),
        "errors": len(rows) - len(ok),
        "judge_errors": sum("judge_error" in r for r in rows),
        "grounded_rate": avg("grounded_rate"),
        "must_mention": avg("must_mention"),
        "specific_peer_rate": avg("specific_peer_rate"),
        "faithfulness": avg("faithfulness"),
        "banned_total": sum(r.get("banned", 0) for r in ok),
        "median_latency_ms": statistics.median([r["latency_ms"] for r in ok]) if ok else None,
        "cost_usd": 0.0,
        "rows": rows,
    }
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / f"{run}.json").write_text(json.dumps(summary, indent=2, default=str) + "\n", "utf-8")
    return summary
