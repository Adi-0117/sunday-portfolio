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
