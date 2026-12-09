from collections import Counter
from datetime import date

from sunday_worker import quiz
from sunday_worker.llm import LLMResult
from sunday_worker.quiz import PublicQuizStory, answer_slot, banned_in, place, week_of

STORY = PublicQuizStory(7, "Arvana Infra bags Rs 1,240 crore order", "It will build a metro section.")
RAW = {
    "question": "How big is the order Arvana Infra won?",
    "right": {"option": "Rs 1,240 crore", "claim": "The order is worth Rs 1,240 crore."},
    "wrong": [
        {"option": "Rs 124 crore", "claim": "The order is worth Rs 124 crore."},
        {"option": "Rs 2,400 crore", "claim": "The order is worth Rs 2,400 crore."},
        {"option": "Rs 12,400 crore", "claim": "The order is worth Rs 12,400 crore."},
    ],
    "explanation": "The headline says the order is worth Rs 1,240 crore.",
}


def _fake(monkeypatch, raw, verdicts):
    res = LLMResult(text="", data=raw, model="m", model_version=None, input_tokens=0,
                    output_tokens=0, thinking_tokens=None, latency_ms=1)
    monkeypatch.setattr(quiz, "generate", lambda conn, call: res)
    monkeypatch.setattr(quiz, "check_claims", lambda *a, **k: verdicts)


def test_week_is_monday():
    assert week_of(date(2026, 12, 9)) == date(2026, 12, 7)
    assert week_of(date(2026, 12, 7)) == date(2026, 12, 7)
    assert week_of(date(2026, 12, 13)) == date(2026, 12, 7)


def test_answer_slot_is_stable_and_spread():
    w = date(2026, 12, 7)
    assert answer_slot(5, w) == answer_slot(5, w)
    counts = Counter(answer_slot(i, w) for i in range(400))
    assert set(counts) == {0, 1, 2, 3}
    assert min(counts.values()) > 60


def test_place_puts_right_answer_at_slot():
    for slot in range(4):
        opts = place("R", ["a", "b", "c"], slot)
        assert len(opts) == 4 and opts[slot] == "R"


def test_banned_catches_advice():
    assert banned_in({"question": "How big was the order?", "right": {"option": "Rs 5 crore"}}) == []
    assert banned_in({"question": "Should you buy the stock now?", "right": {"option": "x"}}) != []
    assert banned_in({"question": "q", "explanation": "You should buy shares", "right": {}}) != []
    assert banned_in({"question": "Is it a target price?", "right": {}}) != []


def test_kept_when_checks_pass(monkeypatch):
    _fake(monkeypatch, RAW, [True, False, False, False, True])
    out = quiz.write_question(None, STORY, date(2026, 12, 7))
    assert out["kept"]
    assert out["options"][out["answer_index"]] == "Rs 1,240 crore"
    assert sorted(out["options"]) == sorted(["Rs 1,240 crore", "Rs 124 crore", "Rs 2,400 crore",
                                             "Rs 12,400 crore"])


def test_dropped_when_a_wrong_answer_is_supported(monkeypatch):
    _fake(monkeypatch, RAW, [True, True, False, False, True])
    out = quiz.write_question(None, STORY, date(2026, 12, 7))
    assert not out["kept"] and "wrong answer" in out["why"]


def test_dropped_when_right_answer_unsupported(monkeypatch):
    _fake(monkeypatch, RAW, [False, False, False, False, True])
    assert quiz.write_question(None, STORY, date(2026, 12, 7))["why"] == "right answer not in the story"


def test_dropped_when_incomplete_or_duplicate(monkeypatch):
    _fake(monkeypatch, {**RAW, "wrong": RAW["wrong"][:2]}, [True] * 5)
    assert quiz.write_question(None, STORY, date(2026, 12, 7))["why"] == "incomplete"
    dup = {**RAW, "wrong": [RAW["wrong"][0], RAW["wrong"][0], RAW["wrong"][1]]}
    _fake(monkeypatch, dup, [True, False, False, False, True])
    assert quiz.write_question(None, STORY, date(2026, 12, 7))["why"] == "duplicate options"
