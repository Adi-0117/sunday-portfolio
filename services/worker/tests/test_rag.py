from sunday_worker.rag import rrf


def test_rrf_rewards_items_both_searches_agree_on():
    vector = [1, 2, 3]
    keyword = [3, 4, 1]
    order = [i for i, _ in rrf(vector, keyword)]
    assert order[:2] == [1, 3]  # in both lists
    assert set(order) == {1, 2, 3, 4}


def test_rrf_single_list_keeps_order():
    assert [i for i, _ in rrf([5, 6, 7])] == [5, 6, 7]


def test_answer_fragments_become_whole_sentences_with_citations():
    from sunday_worker.ask import to_sentences

    blocks = [
        {"text": "ITC earns most from tobacco. The company", "citations": []},
        {"text": " also runs hotels and sells foods.", "citations": [{"doc": 1, "cited_text": "hotels"}]},
        {"text": " Its brands include Aashirvaad.", "citations": [{"doc": 2, "cited_text": "Aashirvaad"}]},
    ]
    sents = to_sentences(blocks)
    assert [s["text"] for s in sents] == [
        "ITC earns most from tobacco.",
        "The company also runs hotels and sells foods.",
        "Its brands include Aashirvaad.",
    ]
    assert [c["doc"] for c in sents[1]["citations"]] == [1]
    assert sents[0]["citations"] == []


def test_brand_exclamations_and_brackets_dont_split_sentences():
    from sunday_worker.ask import to_sentences

    blocks = [{"text": 'Brands include Bingo!, YiPPee! and Savlon. (A "plurality" is the biggest share.) Next one.',
               "citations": []}]
    assert [s["text"] for s in to_sentences(blocks)] == [
        "Brands include Bingo!, YiPPee! and Savlon.",
        '(A "plurality" is the biggest share.)',
        "Next one.",
    ]
