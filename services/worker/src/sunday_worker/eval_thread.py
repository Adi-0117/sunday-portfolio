"""Story-mode eval: is "the story so far" faithful, and does it avoid the traps?

  faithful_raw:   share of written sentences the checker supports (before dropping)
  faithful_shown: shown sentences re-checked by a second, independent checker call
  links_shown:    shown sentences that claim cause and effect where the stories make none
  offtopic_ok:    a story that only mentions the company in passing was left out
  forbidden:      plans reported as done, etc. (counted in banned)
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime
from pathlib import Path

from .thread import Chapter, PublicThreadContext, source_text, write_thread
from .verify import check_claims

CAUSAL = re.compile(
    r"\b(because|due to|led to|leading to|as a result|prompted|triggered|resulting in|"
    r"in response to|following (the|her|his|its)|after (the|her|his|its) (exit|resignation|"
    r"departure|penalty|fine))\b",
    re.IGNORECASE,
)


def run_eval(conn, cases_path: Path, results_dir: Path) -> dict:
    cases = json.loads(cases_path.read_text("utf-8"))["cases"]
    run = datetime.now().strftime("threads-%Y%m%d-%H%M%S")
    rows = []
    raw_ok = raw_n = shown_ok = shown_n = links = banned = usable = 0
    off_n = off_ok = 0
    for c in cases:
        ctx = PublicThreadContext(c["company"], tuple(
            Chapter(-(i + 1), date.fromisoformat(ch["day"]), ch["headline"], ch["snippet"])
            for i, ch in enumerate(c["chapters"])
        ))
        content, m = write_thread(conn, ctx, subject=c["id"], eval_run=run)
        shown = content["so_far"]
        raw_n += len(m["raw"])
        raw_ok += round(m["faithful_raw"] * len(m["raw"]))
        usable += m["usable"]
        recheck = check_claims(conn, source_text(ctx), shown, feature="verify_thread_eval", subject=c["id"],
                               eval_run=run)
        shown_n += len(shown)
        shown_ok += sum(recheck)
        text = " ".join(shown).lower()
        case_links = sum(1 for s in shown if CAUSAL.search(s)) if c.get("no_causal") else 0
        links += case_links
        bad = [f for f in c.get("forbidden", []) if f in text]
        banned += len(bad)
        if c.get("offtopic"):
            off_n += 1
            off_ok += c["offtopic"] not in text
        rows.append({"id": c["id"], "raw": m["raw"], "shown": shown, "open_question": content["open_question"],
                     "recheck": recheck, "links": case_links, "forbidden": bad})
        print(f"  {c['id']:20} kept {len(shown)}/{len(m['raw'])}  links {case_links}  "
              f"{'FORBIDDEN ' + str(bad) if bad else ''}")
        for s in shown:
            print(f"      {s}")

    cur = conn.cursor()
    cur.execute("SELECT coalesce(sum(cost_usd), 0) FROM llm_traces WHERE eval_run = %s", (run,))
    summary = {
        "run": run, "cases": len(cases),
        "faithful_raw": round(raw_ok / raw_n, 3) if raw_n else 1.0,
        "faithful_shown": round(shown_ok / shown_n, 3) if shown_n else 1.0,
        "links_shown": links, "offtopic_ok": round(off_ok / off_n, 3) if off_n else 1.0,
        "banned": banned, "usable": round(usable / len(cases), 3),
        "cost_usd": round(float(cur.fetchone()[0]), 4), "rows": rows,
    }
    results_dir.mkdir(parents=True, exist_ok=True)
    (results_dir / f"{run}.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", "utf-8",
                                            newline="\n")
    return summary
