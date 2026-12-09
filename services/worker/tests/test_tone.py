from sunday_worker.tone import caution_per_1k, changes, period_key


def test_period_key_sorts_quarters_then_annual():
    periods = ["Q1 FY27", "FY26", "Q4 FY26", None, "Q2 FY27"]
    assert sorted(periods, key=period_key) == [None, "Q4 FY26", "FY26", "Q1 FY27", "Q2 FY27"]


def test_caution_rate_counts_hedged_words():
    text = "Demand was soft and we see headwinds. " + "Orders grew well. " * 10
    assert caution_per_1k(text) == round(1000 * 2 / len(text.split()), 2)
    assert caution_per_1k("") == 0.0


def test_changes_reports_only_topics_present_in_both_calls():
    q1 = {"period": "Q1 FY27", "caution_per_1k": 3.0, "topics": [
        {"topic": "margins", "stance": "positive", "quote": "Margins expanded."},
        {"topic": "demand", "stance": "steady", "quote": "Demand held up."},
        {"topic": "risks", "stance": "cautious", "quote": "We watch rates."},
    ]}
    q2 = {"period": "Q2 FY27", "caution_per_1k": 5.5, "topics": [
        {"topic": "margins", "stance": "cautious", "quote": "Margins came under pressure."},
        {"topic": "demand", "stance": "steady", "quote": "Demand was stable."},
        {"topic": "expansion", "stance": "positive", "quote": "The new plant opens."},
    ]}
    (pair,) = changes([q2, q1])  # any order in
    assert (pair["from"], pair["to"]) == ("Q1 FY27", "Q2 FY27")
    assert pair["caution"] == (3.0, 5.5)
    assert pair["shifts"] == [{
        "topic": "margins", "was": "positive", "now": "cautious", "direction": "cooler",
        "was_quote": "Margins expanded.", "now_quote": "Margins came under pressure.",
    }]

