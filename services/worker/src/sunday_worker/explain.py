"""Plain-English company explainers, written by an LLM from public text only.

Grounding: every point must carry a verbatim quote from the source. Quotes are checked
in code. Points whose quote isn't in the source are dropped before anything is shown,
and the share that survived is stored as `grounded_rate` (an eval metric, and a warning
sign when it's low).

Privacy: the prompt is built only from `PublicCompanyContext`. This module never reads
holdings or amounts, so a user's money can't reach a cloud model through it.
"""

from __future__ import annotations

import json
import re
import urllib.parse
from dataclasses import dataclass

from .disclosures import http_get
from .llm import Call, generate
from .verify import check_claims, sentences

WIKI_EXTRACT = (
    "https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1"
    "&exsectionformat=plain&format=json&formatversion=2&titles={}"
)
MAX_SOURCE_CHARS = 8000


@dataclass(frozen=True)
class PublicCompanyContext:
    """Everything the explainer is allowed to see. Public information only."""

    name: str
    industry: str | None
    source_title: str
    source_text: str
    source_url: str


def fetch_article_text(title: str) -> str:
    """Plain text of a Wikipedia article, cut at a paragraph boundary near MAX_SOURCE_CHARS."""
    d = json.loads(http_get(WIKI_EXTRACT.format(urllib.parse.quote(title)), 30))
    text = (d.get("query", {}).get("pages") or [{}])[0].get("extract") or ""
    # Drop reference-style tail sections.
    text = re.split(r"\n(See also|References|External links|Notes|Further reading)\n", text)[0]
    if len(text) > MAX_SOURCE_CHARS:
        cut = text.rfind("\n", 0, MAX_SOURCE_CHARS)
        text = text[: cut if cut > MAX_SOURCE_CHARS // 2 else MAX_SOURCE_CHARS]
    return text.strip()


SYSTEM = """You explain Indian and global listed companies to a beginner investor who does not know finance jargon.
Rules:
- Use ONLY the SOURCE text. If the source doesn't say something, leave it out. Never use outside knowledge.
- Every business point and peer must include "evidence": a short phrase copied EXACTLY, word for word, from the SOURCE (5 to 25 words).
- "peers" are other companies the SOURCE compares this company with. Say exactly how the source relates them (e.g. "larger by assets", "listed alongside as a systemically important bank"). Do not call a company a competitor unless the source does. A peer's "name" must be one specific company (e.g. "State Bank of India"), never a group like "FMCG companies"; put rankings such as "second-largest in India" in the summary instead.
- Plain English, short sentences. No hype.
- Never give buy/sell/hold advice, price targets, or predictions about the share price.
- "watch" items are general things a beginner could keep an eye on (e.g. how a bank's loans grow); phrase them as questions or areas, never predictions."""

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "summary": {"type": "STRING", "description": "2-3 sentences: what the company is and does"},
        "business": {
            "type": "ARRAY",
            "description": "How the company makes money: 2-5 points",
            "items": {
                "type": "OBJECT",
                "properties": {"point": {"type": "STRING"}, "evidence": {"type": "STRING"}},
                "required": ["point", "evidence"],
            },
        },
        "peers": {
            "type": "ARRAY",
            "description": "Companies the source compares this one with; empty if none",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "name": {"type": "STRING"},
                    "relation": {"type": "STRING", "description": "how the source relates them, 3-10 words"},
                    "evidence": {"type": "STRING"},
                },
                "required": ["name", "relation", "evidence"],
            },
        },
        "terms": {
            "type": "ARRAY",
            "description": "1-4 business or finance terms from the source, explained simply",
            "items": {
                "type": "OBJECT",
                "properties": {"term": {"type": "STRING"}, "meaning": {"type": "STRING"}},
                "required": ["term", "meaning"],
            },
        },
        "watch": {"type": "ARRAY", "items": {"type": "STRING"}, "description": "2-3 things to watch"},
    },
    "required": ["summary", "business", "peers", "terms", "watch"],
}


def build_prompt(ctx: PublicCompanyContext) -> str:
    return (
        f"COMPANY: {ctx.name}\n"
        f"INDUSTRY (as fund houses classify it): {ctx.industry or 'unknown'}\n\n"
        f"SOURCE (Wikipedia article \"{ctx.source_title}\"):\n<<<\n{ctx.source_text}\n>>>"
    )


# ---------------------------------------------------------------- checks


def _norm(s: str) -> str:
    s = s.lower().replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = re.sub(r"[\"'`]", "", s)
    return re.sub(r"\s+", " ", s).strip(" .,;:")


def quote_found(quote: str, source: str) -> bool:
    """Is the evidence really in the source? Whitespace, case, quotes and '...' gaps tolerated."""
    src = _norm(source)
    parts = [p for p in (_norm(x) for x in re.split(r"\.\.\.|…", quote)) if len(p) >= 8]
    return bool(parts) and all(p in src for p in parts)


BANNED = re.compile(
    r"\b(buy|sell|hold) (the |this |its )?(stock|share|shares)\b|\btarget price\b|"
    r"\b(will|is going to|likely to) (rise|fall|go up|go down|outperform|underperform)\b|"
    r"\bshould (invest|buy|sell)\b|\bguaranteed returns?\b",
    re.IGNORECASE,
)


def banned_phrases(content: dict) -> list[str]:
    texts = [content.get("summary", "")] + [b.get("point", "") for b in content.get("business", [])]
    texts += list(content.get("watch", []))
    return [m.group(0) for t in texts for m in BANNED.finditer(t or "")]


GENERIC_PEER = re.compile(
    r"\b(companies|firms|players|peers|competitors|sector|industry|market)\b|\bin (india|the world)\b",
    re.IGNORECASE,
)


def is_specific_company(name: str) -> bool:
    """'State Bank of India' yes; 'FMCG companies in India' / 'tobacco company in the world' no."""
    return bool(name.strip()) and not GENERIC_PEER.search(name)


def ground(content: dict, source: str) -> tuple[dict, float, int]:
    """Drop points whose evidence isn't in the source. Returns (kept, grounded_rate, n_checked)."""
    checked = kept = 0
    out = dict(content)
    for key in ("business", "peers"):
        items = []
        for it in content.get(key, []):
            checked += 1
            if quote_found(it.get("evidence", ""), source):
                kept += 1
                items.append(it)
        out[key] = items
    out["peers"] = [p for p in out.get("peers", []) if is_specific_company(p.get("name", ""))]
    return out, (kept / checked if checked else 1.0), checked


# ---------------------------------------------------------------- generate


def explain(conn, ctx: PublicCompanyContext, *, subject: str | None = None,
            model: str | None = None, eval_run: str | None = None) -> tuple[dict, dict]:
    """Returns (grounded content, metrics). Raises LLMError on failure."""
    call = Call(
        feature="company_explainer",
        system=SYSTEM,
        prompt=build_prompt(ctx),
        json_schema=SCHEMA,
        subject=subject,
        eval_run=eval_run,
        send_to_cloud_ok=True,  # PublicCompanyContext holds only public text
        **({"model": model} if model else {}),
    )
    res = generate(conn, call)
    content = res.data if isinstance(res.data, dict) else {}
    grounded, rate, checked = ground(content, ctx.source_text)
    peers = content.get("peers", [])

    # Second pass: a checker reads each claim against the source; unsupported ones go.
    summary = sentences(grounded.get("summary", ""))
    business = grounded.get("business", [])
    kept_peers = grounded.get("peers", [])
    claims = (summary + [b["point"] for b in business]
              + [f"Compared with {p['name']}: {p['relation']}" for p in kept_peers])
    ok = check_claims(conn, ctx.source_text, claims, feature="verify_explainer",
                      subject=subject, eval_run=eval_run)
    n_s, n_b = len(summary), len(business)
    grounded["summary"] = " ".join(s for s, v in zip(summary, ok[:n_s], strict=True) if v)
    grounded["business"] = [b for b, v in zip(business, ok[n_s:n_s + n_b], strict=True) if v]
    grounded["peers"] = [p for p, v in zip(kept_peers, ok[n_s + n_b:], strict=True) if v]
    dropped = [c for c, v in zip(claims, ok, strict=True) if not v]

    metrics = {
        "verified_rate": (sum(ok) / len(ok)) if ok else 1.0,
        "dropped_claims": dropped,
        "usable": bool(grounded["summary"]),
        "specific_peer_rate": (
            sum(is_specific_company(p.get("name", "")) for p in peers) / len(peers) if peers else 1.0
        ),
        "grounded_rate": rate,
        "evidence_checked": checked,
        "banned": banned_phrases(content),
        "latency_ms": res.latency_ms,
        "input_tokens": res.input_tokens,
        "output_tokens": res.output_tokens,
        "model_version": res.model_version,
        "trace_id": res.trace_id,
    }
    return grounded, metrics
