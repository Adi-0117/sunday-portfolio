"""Claim checking: does the SOURCE support each claim? Used in two places:

  - Live, before anything is shown: explainers and story cards drop unsupported claims.
    The quote check alone missed a real error ("HDFC Bank is larger than SBI by assets":
    the quoted sentence existed, the conclusion was backwards); this step catches that.
  - In evals, as the judge.

Same prompt both ways, so the eval measures exactly what the app does.
"""

from __future__ import annotations

import re

from .llm import JUDGE_MODEL, Call, generate

SYSTEM = """You are a strict fact-checker. For each CLAIM, decide whether the SOURCE supports it.
SUPPORTED: the source states it or it follows directly. UNSUPPORTED: not in the source, contradicts it, or reverses a comparison.
A plan, report or rumour stated as a done deal is UNSUPPORTED.
Judge only against the SOURCE, not your own knowledge."""

SCHEMA = {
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


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text or "") if s.strip()]


def check_claims(conn, source: str, claims: list[str], *, feature: str, subject: str | None,
                 eval_run: str | None = None, model: str | None = None,
                 contains_personal_data: bool = False) -> list[bool]:
    """One verdict per claim. A claim the checker skips counts as unsupported.
    Raises LLMError if the check itself fails: unchecked content is never shown."""
    if not claims:
        return []
    listing = "\n".join(f"{i}. {c}" for i, c in enumerate(claims))
    res = generate(conn, Call(
        feature=feature, system=SYSTEM, model=model or JUDGE_MODEL, json_schema=SCHEMA,
        prompt=f"SOURCE:\n<<<\n{source}\n>>>\n\nCLAIMS:\n{listing}",
        temperature=0.0, subject=subject, eval_run=eval_run,
        send_to_cloud_ok=not contains_personal_data,
        contains_personal_data=contains_personal_data,  # e.g. answers about the user's portfolio
    ))
    verdicts = (res.data or {}).get("verdicts", []) if isinstance(res.data, dict) else []
    by_id = {v.get("claim_id"): v.get("verdict") for v in verdicts}
    return [by_id.get(i) == "SUPPORTED" for i in range(len(claims))]
