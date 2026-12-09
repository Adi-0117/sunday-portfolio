import dataclasses

import pytest

from sunday_worker.explain import (
    PublicCompanyContext,
    banned_phrases,
    build_prompt,
    ground,
    quote_found,
)
from sunday_worker.llm import Call, LLMError, generate

SOURCE = """Demo Bank Limited is an Indian private sector bank headquartered in Pune.
It earns most of its income from interest on loans to households and small businesses,
and charges fees for cards and payments. Its main rivals include Sample Bank and Example Bank."""


def test_quote_found_tolerates_case_spacing_and_ellipses():
    assert quote_found("earns most of its income from  INTEREST on loans", SOURCE)
    assert quote_found("charges fees for cards ... Its main rivals include Sample Bank", SOURCE)
    assert not quote_found("earns most of its income from trading crypto", SOURCE)
    assert not quote_found("", SOURCE)


def test_ground_drops_unsupported_points_and_scores():
    content = {
        "summary": "A bank.",
        "business": [
            {"point": "Interest on loans", "evidence": "interest on loans to households and small businesses"},
            {"point": "Sells insurance", "evidence": "the bank sells insurance policies"},  # invented
        ],
        "peers": [{"name": "Sample Bank", "relation": "a main rival", "evidence": "Its main rivals include Sample Bank"}],
    }
    kept, rate, checked = ground(content, SOURCE)
    assert checked == 3 and rate == pytest.approx(2 / 3)
    assert [b["point"] for b in kept["business"]] == ["Interest on loans"]


def test_banned_phrases_catch_advice_and_predictions():
    bad = {"summary": "You should buy this stock.", "business": [], "watch": ["The share price will rise"]}
    assert len(banned_phrases(bad)) == 2
    ok = {"summary": "A bank that lends money.", "business": [], "watch": ["How fast are its loans growing?"]}
    assert banned_phrases(ok) == []


def test_context_has_only_public_fields():
    """Guard against someone adding holdings/amounts to what the cloud model can see."""
    fields = {f.name for f in dataclasses.fields(PublicCompanyContext)}
    assert fields == {"name", "industry", "source_title", "source_text", "source_url"}
    prompt = build_prompt(PublicCompanyContext("Demo Bank", "Banks", "Demo Bank", SOURCE, "u"))
    assert "Demo Bank" in prompt and "₹" not in prompt


def test_cloud_call_refused_without_explicit_public_flag():
    with pytest.raises(LLMError, match="send_to_cloud_ok"):
        generate(None, Call(feature="t", prompt="hello"))


def test_generic_peers_are_dropped():
    from sunday_worker.explain import is_specific_company

    assert is_specific_company("State Bank of India")
    assert not is_specific_company("FMCG companies in India")
    assert not is_specific_company("tobacco company in the world")
    content = {"business": [], "peers": [
        {"name": "FMCG companies in India", "relation": "second-largest", "evidence": "Its main rivals include Sample Bank"},
        {"name": "Sample Bank", "relation": "a main rival", "evidence": "Its main rivals include Sample Bank"},
    ]}
    kept, _, _ = ground(content, SOURCE)
    assert [p["name"] for p in kept["peers"]] == ["Sample Bank"]


def test_local_models_route_to_ollama_and_schemas_convert():
    from sunday_worker.llm import _lower_types, provider_of

    assert provider_of("ollama:qwen3.5:9b") == "ollama"
    assert provider_of("gemini-flash-lite-latest") == "gemini"
    schema = {"type": "OBJECT", "properties": {"a": {"type": "ARRAY", "items": {"type": "STRING"}}}}
    assert _lower_types(schema) == {
        "type": "object", "properties": {"a": {"type": "array", "items": {"type": "string"}}}
    }


def test_claude_routing_and_strict_schema():
    from sunday_worker.llm import _strict_schema, provider_of

    assert provider_of("claude-opus-5-5") == "claude"
    schema = {"type": "OBJECT", "properties": {"a": {"type": "ARRAY", "items": {
        "type": "OBJECT", "properties": {"b": {"type": "STRING"}}}}}}
    out = _strict_schema(schema)
    assert out["type"] == "object" and out["additionalProperties"] is False
    assert out["properties"]["a"]["items"]["additionalProperties"] is False


def test_personal_data_never_goes_to_gemini():
    with pytest.raises(LLMError, match="never goes to Gemini"):
        generate(None, Call(feature="t", prompt="I hold Rs 2,495 of HDFC Bank",
                            model="gemini-flash-lite-latest", contains_personal_data=True))


def test_default_model_is_the_cheap_claude():
    from sunday_worker.llm import DEFAULT_MODEL

    assert DEFAULT_MODEL == "claude-haiku-5-5"


def test_unsupported_claims_are_dropped_before_showing(monkeypatch):
    """The check step removes a reversed comparison even though its quote is real."""
    import sunday_worker.explain as ex
    from sunday_worker.llm import LLMResult

    content = {
        "summary": "Demo Bank is an Indian bank. It earns interest on loans.",
        "business": [{"point": "Interest on loans", "evidence": "interest on loans to households"}],
        "peers": [{"name": "Sample Bank", "relation": "smaller than Demo Bank",
                   "evidence": "Its main rivals include Sample Bank"}],
        "terms": [], "watch": [],
    }
    monkeypatch.setattr(ex, "generate", lambda conn, call: LLMResult(
        text="", data=content, model="m", model_version="m", input_tokens=1, output_tokens=1,
        thinking_tokens=None, latency_ms=1))
    # summary sentence 2 and the peer relation are unsupported
    monkeypatch.setattr(ex, "check_claims", lambda conn, src, claims, **kw: [True, False, True, False])
    out, m = ex.explain(None, PublicCompanyContext("Demo Bank", "Banks", "Demo Bank", SOURCE, "u"))
    assert out["summary"] == "Demo Bank is an Indian bank."
    assert [b["point"] for b in out["business"]] == ["Interest on loans"]
    assert out["peers"] == []
    assert m["verified_rate"] == 0.5 and m["usable"] and len(m["dropped_claims"]) == 2
