"""Score headline → company tagging on evals/news_tagging.json (offline, deterministic)."""

from __future__ import annotations

import json
from pathlib import Path

from .news import AliasIndex, is_tip


def score(path: Path) -> dict:
    d = json.loads(path.read_text("utf-8"))
    idx = AliasIndex.build(d["companies"])
    tp = fp = fn = 0
    misses = []
    for c in d["cases"]:
        got = set(idx.tag(c["text"]))
        want = set(c["expect"])
        tp += len(got & want)
        fp += len(got - want)
        fn += len(want - got)
        if got != want:
            misses.append({"text": c["text"], "expected": sorted(want), "got": sorted(got)})
    precision = tp / (tp + fp) if tp + fp else 1.0
    recall = tp / (tp + fn) if tp + fn else 1.0
    tips = d.get("tip_cases", [])
    tip_wrong = [t["text"] for t in tips if is_tip(t["text"]) != t["tip"]]
    return {"cases": len(d["cases"]), "precision": precision, "recall": recall, "misses": misses,
            "tip_cases": len(tips), "tip_accuracy": 1 - len(tip_wrong) / len(tips) if tips else 1.0,
            "tip_wrong": tip_wrong}
