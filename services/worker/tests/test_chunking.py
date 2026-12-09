from sunday_worker.chunking import FIXED_OVERLAP, FIXED_WORDS, chunk_fixed, chunk_structure

DOC = """Demo Bank Limited is an Indian bank headquartered in Pune. It was founded in 1994.

History
Demo Bank began as a small lender. """ + ("It grew steadily across western India. " * 30) + """

Business segments
The bank earns most of its income from interest on loans. It also earns fees from cards and payments.

Competition
Its main rivals include Sample Bank and Example Bank."""


def test_fixed_windows_overlap_and_cover_everything():
    chunks = chunk_fixed(DOC)
    words = DOC.split()
    assert len(chunks[0].text.split()) == FIXED_WORDS
    # consecutive windows share FIXED_OVERLAP words
    assert chunks[0].text.split()[-FIXED_OVERLAP:] == chunks[1].text.split()[:FIXED_OVERLAP]
    assert chunks[-1].text.split()[-1] == words[-1]


def test_structure_follows_headings_and_never_mixes_sections():
    chunks = chunk_structure(DOC)
    headings = [c.heading for c in chunks]
    assert "History" in headings and "Business segments" in headings and "Competition" in headings
    biz = [c for c in chunks if c.heading == "Business segments"]
    assert len(biz) == 1 and "interest on loans" in biz[0].text and "rivals" not in biz[0].text


def test_structure_splits_long_paragraphs_at_sentences():
    chunks = chunk_structure(DOC)
    for c in chunks:
        assert len(c.text.split()) <= 230
        assert c.text.rstrip().endswith((".", "!", "?")) or c is chunks[-1]


def test_empty_text():
    assert chunk_fixed("") == [] and chunk_structure("") == []
