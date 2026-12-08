from sunday_worker.profiles import name_similarity, plausible, search_name


def test_search_name_strips_suffixes_and_share_classes():
    assert search_name("HDFC Bank Limited") == "HDFC Bank"
    assert search_name("Alphabet Inc A") == "Alphabet"
    assert search_name("Microsoft Corp") == "Microsoft"


def test_extra_words_in_the_title_lower_the_match():
    assert name_similarity("ITC Limited", "ITC Limited") == 1.0
    assert name_similarity("ITC Limited", "ITC Entertainment") == 0.5  # below MIN_SIMILARITY
    assert name_similarity("ITC Limited", "ITC Limited") > name_similarity("ITC Limited", "ITC Entertainment")


def test_plausible_needs_company_text():
    assert plausible("Demo Bank Limited", "Demo Bank", "Demo Bank is an Indian private sector bank.")
    assert not plausible("Demo Ganga Limited", "Demo Ganga", "Demo Ganga is a river in Kerala.")


def test_redirect_title_counts():
    from sunday_worker.profiles import _hit_score

    hit = {"title": "DemoTech", "matched_title": "Demo Technologies"}
    assert _hit_score("Demo Technologies Limited", hit) == 1.0


def test_india_counts_and_apostrophes_do_not():
    from sunday_worker.profiles import MIN_SIMILARITY

    assert name_similarity("ABB India Ltd.", "ABB") < MIN_SIMILARITY  # parent, not the same company
    assert name_similarity("Divis Laboratories Ltd.", "Divi's Laboratories") == 1.0
    assert name_similarity("Maruti Suzuki India Limited", "Maruti Suzuki") >= MIN_SIMILARITY
