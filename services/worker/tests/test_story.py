import dataclasses

from sunday_worker.story import PublicStoryContext, numbers_grounded, numbers_in, story_banned


def test_numbers_normalise_commas_and_trailing_dots():
    assert numbers_in("Rs 5,000 crore order, shares up 12.5%.") == {"5000", "12.5"}


def test_invented_numbers_fail_the_grounding_check():
    src = "Demo Bank Q3 profit rises 12% to Rs 5,000 crore"
    assert numbers_grounded("Profit rose 12% to Rs 5000 crore in Q3.", src)
    assert not numbers_grounded("Profit rose 15% to Rs 5,000 crore.", src)  # 15 isn't in the source


def test_story_context_is_public_only():
    fields = {f.name for f in dataclasses.fields(PublicStoryContext)}
    assert fields == {"headline", "snippet", "source", "companies"}


def test_story_banned_phrases():
    assert story_banned({"what_happened": "x", "why_it_matters": "You should buy this stock.", "watch": "y"})
    assert not story_banned({"what_happened": "Profit rose.", "why_it_matters": "Profits pay dividends.", "watch": "Will it last?"})
