from pathlib import Path

from sunday_worker.eval_tagging import score
from sunday_worker.news import aliases_for, is_tip, parse_rss, same_story

EVAL = Path(__file__).resolve().parents[3] / "evals" / "news_tagging.json"


def test_tagging_eval_meets_the_bar():
    s = score(EVAL)
    assert s["precision"] >= 0.95, s["misses"]
    assert s["recall"] >= 0.9, s["misses"]
    assert s["tip_accuracy"] == 1.0, s["tip_wrong"]


def test_generic_words_are_never_aliases_alone():
    aliases = [a for a, _ in aliases_for("Coal India Limited")]
    assert "Coal India" in aliases and "Coal" not in aliases
    assert [a for a, _ in aliases_for("Power Grid Corporation of India Limited")].count("Power Grid") == 1


def test_tips_are_flagged():
    assert is_tip("Buy HDFC Bank; target of Rs 1,850: ICICI Securities")
    assert is_tip("Stocks to buy: 7 bank bets can deliver up to 18% returns")
    assert not is_tip("HDFC Bank Q3 profit rises 12% as loan growth stays strong")


def test_parse_rss_keeps_headline_link_and_short_snippet():
    xml = """<rss><channel><item><title><![CDATA[Demo Bank profit &amp; loss]]></title>
    <link>https://example.com/a</link><pubDate>Tue, 08 Dec 2026 09:30:00 +0530</pubDate>
    <description><![CDATA[<p>Demo Bank reported ...</p>]]></description></item></channel></rss>"""
    (it,) = parse_rss("demo", xml)
    assert (it.title, it.url, it.snippet) == ("Demo Bank profit & loss", "https://example.com/a", "Demo Bank reported ...")
    assert it.published_at.utcoffset().total_seconds() == 5.5 * 3600


def test_same_story_across_sources():
    assert same_story("HDFC Bank Q3 profit rises 12% on loan growth",
                      "HDFC Bank Q3 profit rises 12%, loan growth strong")
    assert not same_story("HDFC Bank Q3 profit rises", "Infosys wins European deal")
