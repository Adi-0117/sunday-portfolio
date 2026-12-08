"""One interface for every LLM the app uses, with tracing on every call.

Providers: Gemini (free tier, cloud) now; Ollama (local, private) next. Callers ask for
JSON against a schema and get parsed JSON back, or an LLMError.

Privacy rule: the free Gemini tier may use prompts to improve Google's products, so only
public information may be sent to it. Features that touch the user's own holdings must
use a local provider. `send_to_cloud_ok` makes that an explicit, checked decision.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field

import psycopg

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent"

DEFAULT_MODEL = os.environ.get("LLM_MODEL", "gemini-flash-lite-latest")
JUDGE_MODEL = os.environ.get("JUDGE_MODEL", "gemma-4-26b-a4b-it")


class LLMError(RuntimeError):
    pass


@dataclass
class LLMResult:
    text: str
    data: object | None
    model: str
    model_version: str | None
    input_tokens: int | None
    output_tokens: int | None
    thinking_tokens: int | None
    latency_ms: int
    trace_id: int | None = None


@dataclass
class Call:
    """Everything needed to make (and trace) one LLM call."""

    feature: str
    prompt: str
    system: str = ""
    model: str = DEFAULT_MODEL
    json_schema: dict | None = None
    temperature: float = 0.2
    subject: str | None = None
    eval_run: str | None = None
    send_to_cloud_ok: bool = False  # caller asserts the prompt holds only public information
    extra: dict = field(default_factory=dict)


def _strip_fences(text: str) -> str:
    t = text.strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1] if "\n" in t else t
        t = t.rsplit("```", 1)[0]
    return t.strip()


def _gemini(call: Call) -> LLMResult:
    if not call.send_to_cloud_ok:
        raise LLMError("refusing to send a prompt to a cloud model without send_to_cloud_ok=True")
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise LLMError("GEMINI_API_KEY is not set (add it to .env at the repo root)")

    gemma = call.model.startswith("gemma")
    prompt = call.prompt
    body: dict = {"generationConfig": {"temperature": call.temperature}}
    if call.json_schema and not gemma:
        body["generationConfig"]["responseMimeType"] = "application/json"
        body["generationConfig"]["responseSchema"] = call.json_schema
    if call.system and not gemma:
        body["systemInstruction"] = {"parts": [{"text": call.system}]}
    elif call.system:  # Gemma on this API has no system role: prepend it
        prompt = f"{call.system}\n\n{prompt}"
    if call.json_schema and gemma:
        prompt += "\n\nReply with JSON only, matching this schema:\n" + json.dumps(call.json_schema)
    body["contents"] = [{"role": "user", "parts": [{"text": prompt}]}]

    req = urllib.request.Request(
        GEMINI_URL.format(call.model),
        data=json.dumps(body).encode(),
        headers={"x-goog-api-key": key, "Content-Type": "application/json"},
    )
    start = time.monotonic()
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.loads(r.read())
            break
        except urllib.error.HTTPError as e:
            # 429 = free-tier rate limit, 503 = model overloaded: both are worth waiting out.
            if e.code in (429, 503) and attempt < 3:
                time.sleep(15 * (attempt + 1))
                continue
            raise LLMError(f"HTTP {e.code}: {e.read()[:300]!r}") from e
        except TimeoutError as e:
            if attempt < 3:
                continue
            raise LLMError("timed out") from e
    latency = int((time.monotonic() - start) * 1000)

    cands = d.get("candidates") or []
    if not cands:
        raise LLMError(f"no candidates (blocked?): {json.dumps(d.get('promptFeedback'))[:300]}")
    parts = cands[0].get("content", {}).get("parts", [])
    text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    usage = d.get("usageMetadata", {})
    data = None
    if call.json_schema:
        try:
            data = json.loads(_strip_fences(text))
        except json.JSONDecodeError as e:
            raise LLMError(f"model returned invalid JSON: {text[:200]!r}") from e
    return LLMResult(
        text=text,
        data=data,
        model=call.model,
        model_version=d.get("modelVersion"),
        input_tokens=usage.get("promptTokenCount"),
        output_tokens=usage.get("candidatesTokenCount"),
        thinking_tokens=usage.get("thoughtsTokenCount"),
        latency_ms=latency,
    )


def generate(conn: psycopg.Connection | None, call: Call) -> LLMResult:
    """Run one call and write a trace row (success or failure) when a connection is given."""
    start = time.monotonic()
    try:
        res = _gemini(call)
    except LLMError as e:
        if conn is not None:
            _trace(conn, call, None, status="error", error=str(e),
                   latency_ms=int((time.monotonic() - start) * 1000))
        raise
    if conn is not None:
        res.trace_id = _trace(conn, call, res, status="ok", error=None, latency_ms=res.latency_ms)
    return res


def _trace(conn, call: Call, res: LLMResult | None, *, status: str, error: str | None,
           latency_ms: int) -> int:
    with conn.transaction():
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO llm_traces (feature, provider, model, model_version, subject, prompt,
              output, status, error, input_tokens, output_tokens, thinking_tokens, latency_ms,
              cost_usd, eval_run)
            VALUES (%s, 'gemini', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 0, %s)
            RETURNING id
            """,
            (call.feature, call.model, res.model_version if res else None, call.subject,
             (call.system + "\n\n" + call.prompt).strip(), res.text if res else None, status,
             error, res.input_tokens if res else None, res.output_tokens if res else None,
             res.thinking_tokens if res else None, latency_ms, call.eval_run),
        )
        return cur.fetchone()[0]
