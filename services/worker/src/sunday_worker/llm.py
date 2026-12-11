"""One interface for every LLM the app uses, with tracing on every call.

Providers, picked by model name:
  "claude-..."      Claude API (Adi's own key; the default)
  "ollama:<name>"   local model via Ollama (tried; too slow on this laptop)
  anything else     Gemini (free tier; used for the eval judge)
Callers ask for JSON against a schema and get parsed JSON back, or an LLMError.

Privacy rules, enforced here (Adi's decision, 2026-12-09):
  - `send_to_cloud_ok=True`: the prompt holds only public information. Any cloud model.
  - `contains_personal_data=True`: the prompt holds Adi's holdings or amounts. Claude only
    (the API doesn't train on inputs by default). Gemini refuses: its free tier may use
    prompts to improve Google's products.
"""

from __future__ import annotations

import contextvars
import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field

import psycopg

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent"
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
LOCAL_MODEL = os.environ.get("LOCAL_MODEL", "ollama:qwen3.5:9b")

# Cheapest current Claude by Adi's choice ("don't use high costing models").
DEFAULT_MODEL = os.environ.get("LLM_MODEL", "claude-haiku-5-5")
CLAUDE_EFFORT = os.environ.get("CLAUDE_EFFORT", "medium")

# USD per million tokens (input, output). Output includes thinking tokens.
# Haiku 5.5 prompts over 100K tokens bill at $0.50 / $2.50; ours are ~3K.
CLAUDE_PRICES = {
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}
# Models with a server-side refusal fallback. Haiku has none: a refusal is just an error.
_FALLBACK_MODELS = {"claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"}
# Eval judge. Was Gemma (free tier) until its overload errors kept stalling evals.
JUDGE_MODEL = os.environ.get("JUDGE_MODEL", "claude-haiku-5-5")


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
    cost_usd: float = 0.0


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
    contains_personal_data: bool = False  # holdings/amounts inside: Claude only, never Gemini
    extra: dict = field(default_factory=dict)
    # Claude only: source documents sent as citable blocks; the answer comes back with
    # citations (data = {"blocks": [{"text", "citations": [{"doc", "cited_text"}]}]}).
    documents: list[dict] | None = None  # [{"title": str, "text": str}]


def _strip_fences(text: str) -> str:
    t = text.strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1] if "\n" in t else t
        t = t.rsplit("```", 1)[0]
    return t.strip()


def provider_of(model: str) -> str:
    if model.startswith("claude-"):
        return "claude"
    return "ollama" if model.startswith("ollama:") else "gemini"


def _user_content(call: Call):
    """Plain prompt, or citable documents followed by the question."""
    if not call.documents:
        return call.prompt
    blocks = [
        {"type": "document", "source": {"type": "text", "media_type": "text/plain", "data": d["text"]},
         "title": d["title"][:500], "citations": {"enabled": True}}
        for d in call.documents
    ]
    return [*blocks, {"type": "text", "text": call.prompt}]


def _strict_schema(schema):
    """JSON Schema for Claude structured outputs: lowercase types, closed objects."""
    s = _lower_types(schema)

    def close(node):
        if isinstance(node, dict):
            if node.get("type") == "object":
                node.setdefault("additionalProperties", False)
            for v in node.values():
                close(v)
        elif isinstance(node, list):
            for v in node:
                close(v)
        return node

    return close(s)


_claude_client = None


def _claude(call: Call) -> LLMResult:
    """Claude via the official SDK: structured JSON output, refusal fallback, real cost."""
    import anthropic

    if not (call.send_to_cloud_ok or call.contains_personal_data):
        raise LLMError("mark the prompt send_to_cloud_ok (public) or contains_personal_data")
    global _claude_client
    if _claude_client is None:
        try:
            _claude_client = anthropic.Anthropic()  # ANTHROPIC_API_KEY from .env, or `ant auth login`
        except anthropic.AnthropicError as e:
            raise LLMError(f"Claude client not configured: {e}") from e

    kwargs: dict = {
        "model": call.model,
        "max_tokens": 16000,
        "messages": [{"role": "user", "content": _user_content(call)}],
        "output_config": {"effort": call.extra.get("effort", CLAUDE_EFFORT)},
    }
    if call.model in _FALLBACK_MODELS:
        # On a safety decline, the API re-runs the request on a suitable fallback model.
        kwargs["betas"] = ["server-side-fallback-2026-07-01"]
        kwargs["fallbacks"] = "default"
    if call.system:
        kwargs["system"] = call.system
    if call.json_schema:
        kwargs["output_config"]["format"] = {"type": "json_schema", "schema": _strict_schema(call.json_schema)}

    start = time.monotonic()
    try:
        resp = _claude_client.beta.messages.create(**kwargs)
    except anthropic.AuthenticationError as e:
        raise LLMError("Claude API key missing or invalid (ANTHROPIC_API_KEY in .env)") from e
    except anthropic.RateLimitError as e:
        raise LLMError("Claude rate limit hit, even after the SDK's retries") from e
    except anthropic.BadRequestError as e:
        raise LLMError(f"Claude rejected the request: {e.message}") from e
    except anthropic.APIStatusError as e:
        raise LLMError(f"Claude API error {e.status_code}: {e.message}") from e
    except anthropic.APIConnectionError as e:
        raise LLMError(f"Claude API unreachable: {e}") from e
    latency = int((time.monotonic() - start) * 1000)

    if resp.stop_reason == "refusal":
        cat = getattr(resp.stop_details, "category", None) if resp.stop_details else None
        raise LLMError(f"Claude declined the request (category: {cat})")
    if resp.stop_reason == "max_tokens":
        raise LLMError("Claude hit max_tokens before finishing")

    text = "".join(b.text for b in resp.content if b.type == "text")
    data = None
    if call.documents:
        data = {"blocks": [
            {"text": b.text,
             "citations": [{"doc": c.document_index, "cited_text": c.cited_text}
                           for c in (getattr(b, "citations", None) or [])]}
            for b in resp.content if b.type == "text"
        ]}
    elif call.json_schema:
        try:
            data = json.loads(text)
        except json.JSONDecodeError as e:
            raise LLMError(f"model returned invalid JSON: {text[:200]!r}") from e

    pin, pout = CLAUDE_PRICES.get(resp.model, CLAUDE_PRICES.get(call.model, (0.0, 0.0)))
    usage = resp.usage
    return LLMResult(
        text=text, data=data, model=call.model, model_version=resp.model,
        input_tokens=usage.input_tokens, output_tokens=usage.output_tokens,
        thinking_tokens=None, latency_ms=latency,
        cost_usd=(usage.input_tokens * pin + usage.output_tokens * pout) / 1_000_000,
    )


def _lower_types(schema):
    """Gemini wants "OBJECT"/"STRING"; JSON Schema (Ollama) wants "object"/"string"."""
    if isinstance(schema, dict):
        return {k: (v.lower() if k == "type" and isinstance(v, str) else _lower_types(v))
                for k, v in schema.items()}
    if isinstance(schema, list):
        return [_lower_types(x) for x in schema]
    return schema


def _ollama(call: Call) -> LLMResult:
    """Local model via Ollama. Nothing leaves this machine, so no cloud check is needed."""
    name = call.model.split(":", 1)[1]
    messages = ([{"role": "system", "content": call.system}] if call.system else []) + [
        {"role": "user", "content": call.prompt}
    ]
    body = {
        "model": name,
        "messages": messages,
        "stream": False,
        "think": False,  # skip long hidden reasoning: too slow on a laptop CPU
        "options": {"temperature": call.temperature, "num_ctx": 8192},
    }
    if call.json_schema:
        body["format"] = _lower_types(call.json_schema)
    req = urllib.request.Request(
        f"{OLLAMA_URL}/api/chat", data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    start = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=1800) as r:  # CPU inference can take minutes
            d = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise LLMError(f"Ollama HTTP {e.code}: {e.read()[:300]!r}") from e
    except (urllib.error.URLError, TimeoutError) as e:
        raise LLMError(f"Ollama not reachable at {OLLAMA_URL} (is it running?): {e}") from e
    latency = int((time.monotonic() - start) * 1000)
    text = d.get("message", {}).get("content", "")
    data = None
    if call.json_schema:
        try:
            data = json.loads(_strip_fences(text))
        except json.JSONDecodeError as e:
            raise LLMError(f"model returned invalid JSON: {text[:200]!r}") from e
    return LLMResult(
        text=text, data=data, model=call.model, model_version=f"ollama:{d.get('model', name)}",
        input_tokens=d.get("prompt_eval_count"), output_tokens=d.get("eval_count"),
        thinking_tokens=None, latency_ms=latency,
    )


def _gemini(call: Call) -> LLMResult:
    if call.contains_personal_data:
        raise LLMError("personal data never goes to Gemini's free tier (it may train on prompts)")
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


# Whose question is being answered (portfolios.id), so every call it makes, the checker's
# included, is traced to that person. Unset for shared work (Today, story cards, evals).
_portfolio: contextvars.ContextVar[int | None] = contextvars.ContextVar("llm_portfolio", default=None)


def traced_to(portfolio_id: int | None) -> contextvars.Token:
    """Attribute the LLM calls that follow to one portfolio; pass the token to `untraced`."""
    return _portfolio.set(portfolio_id)


def untraced(token: contextvars.Token) -> None:
    _portfolio.reset(token)


def generate(conn: psycopg.Connection | None, call: Call) -> LLMResult:
    """Run one call and write a trace row (success or failure) when a connection is given."""
    start = time.monotonic()
    try:
        provider = provider_of(call.model)
        res = (_claude(call) if provider == "claude"
               else _ollama(call) if provider == "ollama" else _gemini(call))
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
              cost_usd, eval_run, portfolio_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (call.feature, provider_of(call.model), call.model,
             res.model_version if res else None, call.subject,
             (call.system + "\n\n" + call.prompt).strip(), res.text if res else None, status,
             error, res.input_tokens if res else None, res.output_tokens if res else None,
             res.thinking_tokens if res else None, latency_ms,
             round(res.cost_usd, 6) if res else 0, call.eval_run, _portfolio.get()),
        )
        return cur.fetchone()[0]
