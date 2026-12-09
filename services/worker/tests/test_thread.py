from datetime import date

from sunday_worker import thread
from sunday_worker.llm import LLMResult
from sunday_worker.news import is_market_wrap
from sunday_worker.thread import Chapter, PublicThreadContext, source_text

CTX = PublicThreadContext("Arvana Infra", (
    Chapter(1, date(2026, 12, 1), "Arvana Infra bags Rs 1,240 crore order", "A metro order in Pune."),
    Chapter(2, date(2026, 12, 5), "Arvana Infra plans QIP of up to Rs 3,000 crore", ""),
))


def _fake(monkeypatch, data, verdicts):
    res = LLMResult(text="", data=data, model="m", model_version=None, input_tokens=0,
                    output_tokens=0, thinking_tokens=None, latency_ms=1)
    monkeypatch.setattr(thread, "generate", lambda conn, call: res)
    seen = {}

    def check(conn, source, claims, **k):
        seen["claims"] = claims
        return verdicts[: len(claims)]

    monkeypatch.setattr(thread, "check_claims", check)
    return seen


def test_source_has_dates_in_order():
    s = source_text(CTX)
    assert s.index("(1 December 2026)") < s.index("(5 December 2026)")
    assert "STORY 1" in s and "STORY 2" in s


def test_unsupported_and_ungrounded_sentences_are_dropped(monkeypatch):
    _fake(monkeypatch, {"so_far": [
        "Arvana Infra won a Rs 1,240 crore metro order.",
        "It then raised Rs 3,000 crore.",          # checker says no
        "The order is worth Rs 5,000 crore.",      # checker says yes, but the number isn't in the source
    ], "open_question": "Will shareholders approve the QIP?"}, [True, False, True])
    content, m = thread.write_thread(None, CTX)
    assert content["so_far"] == ["Arvana Infra won a Rs 1,240 crore metro order."]
    assert m["dropped"] == 2 and m["usable"]
    assert content["open_question"] == "Will shareholders approve the QIP?"


def test_advice_never_reaches_the_checker_or_the_page(monkeypatch):
    seen = _fake(monkeypatch, {"so_far": ["You should buy the stock now.", "It won an order."],
                               "open_question": "Is it a target price story?"}, [True, True])
    content, _ = thread.write_thread(None, CTX)
    assert seen["claims"] == ["It won an order."]
    assert content["open_question"] is None


def test_nothing_left_is_not_usable(monkeypatch):
    _fake(monkeypatch, {"so_far": ["Made up."], "open_question": ""}, [False])
    content, m = thread.write_thread(None, CTX)
    assert content["so_far"] == [] and not m["usable"]


def test_market_wrap_matches_the_web_rule():
    # Same cases as apps/web/src/lib/news.test.ts
    assert is_market_wrap("Sensex today | Stock Market Live: Sensex up 100 pts, Nifty near 25,900")
    assert is_market_wrap("Sensex up 301 points at 84,708 in early trade")
    assert is_market_wrap("Stocks drift higher; Nifty above 26,000 as Fed decision awaited")
    assert not is_market_wrap("HDFC Bank gains modestly despite senior banker's exit")


def test_comments_about_the_stories_are_dropped(monkeypatch):
    seen = _fake(monkeypatch, {"so_far": ["It won an order.", "The two stories do not link these events.",
                                          "Separately, these events were reported two days apart."],
                               "open_question": ""}, [True])
    thread.write_thread(None, CTX)
    assert seen["claims"] == ["It won an order."]
