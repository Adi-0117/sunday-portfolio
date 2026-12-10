from sunday_worker.eval_story_ask import thinking_problems
from sunday_worker.story_ask import _unseen_numbers, news_outlet


def test_reasoning_with_numbers_the_facts_lack_is_dropped():
    facts = "The duty fell from 20% to 10%. Prices rose 14% last year."
    assert not _unseen_numbers("A 10% cut could lower costs.", facts)
    assert _unseen_numbers("Prices could fall by 5% within weeks.", facts)
    assert not _unseen_numbers("Cheaper oil could help restaurants.", facts)
    assert not _unseen_numbers("Imports of 1,200 tonnes", "about 1200 tonnes")


def test_reasoning_rule_breaks_are_found():
    assert thinking_problems(["Restaurants could pay less for oil."], []) == []
    assert thinking_problems(["Prices will fall."], [])
    assert thinking_problems(["It may be a good time to buy."], [])
    assert thinking_problems(["The minister, Goyal, said so."], ["Goyal"])


def test_news_outlet_names():
    assert news_outlet("et_markets") == "Economic Times"
    assert news_outlet("livemint_companies") == "Mint"
    assert news_outlet("bbc_world") == "BBC"


def test_only_bare_meta_sentences_skip_the_check():
    from sunday_worker.story_ask import is_meta

    assert is_meta("The documents don't name the minister.")
    assert is_meta("The story doesn't name the minister.")
    assert is_meta("The announcement doesn't name a specific minister.")
    assert is_meta("Whether costs change depends on details the documents don't cover.")
    assert not is_meta("The documents don't name him, but Goyal announced it.")  # a claim rides along
    assert not is_meta("The reports don't say, yet prices fell 5%.")
    assert not is_meta("Prices of cooking oil rose last year.")


def test_advice_check_ignores_ordinary_buying():
    assert thinking_problems(["Cheaper oil could help Indian buyers."], []) == []
    assert thinking_problems(["Investors should buy refiners now."], [])
