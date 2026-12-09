from sunday_worker.docs import clean, guess_company, guess_kind, guess_period
from sunday_worker.news import AliasIndex


def test_clean_joins_hyphenated_words_and_drops_page_numbers():
    raw = "manage-\nment said margins\n\nPage 3 of 20\n\n\n\nimproved."
    assert clean(raw) == "management said margins\n\nimproved."


def test_guess_kind_and_period():
    assert guess_kind("DEMOTECH_Transcript_Q2FY27.pdf", "") == "transcript"
    assert guess_kind("report.pdf", "Integrated Annual Report 2025-26") == "annual_report"
    assert guess_period("DEMO Q2 FY27 call.pdf", "") == "Q2 FY27"
    assert guess_period("call.pdf", "Earnings call for Q1 FY2026-27") == "Q1 FY27"
    assert guess_period("DEMO_Q4FY26_transcript.pdf", "") == "Q4 FY26"
    assert guess_period("Annual Report FY2025-26.pdf", "") == "FY26"
    assert guess_period("notes.pdf", "nothing here") is None


def test_guess_company_by_mentions():
    idx = AliasIndex.build({"INE000A01011": "Demo Bank Limited", "INE000B01011": "Sample Motors Limited"})
    text = "Demo Bank earnings call. Demo Bank management said... Sample Motors was mentioned once."
    assert guess_company(idx, "transcript.pdf", text) == "INE000A01011"
