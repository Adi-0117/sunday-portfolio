from sunday_worker.world import (
    Headline,
    ItnItem,
    Picked,
    WikiPage,
    apply_verdicts,
    banned_in,
    collect_claims,
    drop_ungrounded_tiles,
    editor_prompt,
    fallback_headline,
    free_licence,
    keep,
    outlet,
    parse_itn,
    photo_candidates,
    relevant,
    ungrounded_numbers,
)

ITN_HTML = """
<div><ul>
<li><a href="/wiki/Adama_Barrow" title="Adama Barrow">Adama Barrow</a> (pictured) wins re-election in the
<a href="/wiki/2026_Gambian_presidential_election">Gambian presidential election</a>.</li>
<li>The <a href="/wiki/World_Meteorological_Organization">WMO</a> declares the strongest El Ni&ntilde;o.</li>
</ul>
<div>Ongoing: <ul><li><a href="/wiki/Iran_war">Iran war</a></li></ul></div>
<a href="/wiki/Portal:Current_events">More current events</a></div>
"""


def test_parse_itn_reads_blurbs_only():
    items = parse_itn(ITN_HTML)
    assert [i.text for i in items] == [
        "Adama Barrow wins re-election in the Gambian presidential election.",
        "The WMO declares the strongest El Niño.",
    ]
    assert items[0].links == ["Adama Barrow", "2026 Gambian presidential election"]
    assert all("Iran war" not in i.text for i in items)  # "Ongoing" is not a blurb


def test_fallback_headline_skips_live_blogs():
    rows = [("indianexpress_world", "Israel Knesset Voting Live Updates: Eisenkot set to unseat Netanyahu", ""),
            ("bbc_world", "Eisenkot set to replace Netanyahu after Knesset vote", ""),
            ("guardian_world", "Israel's parliament votes on new government led by Gadi Eisenkot", "")]
    assert fallback_headline(rows) == "Eisenkot set to replace Netanyahu after Knesset vote"


def test_outlet_merges_feeds_of_one_publisher():
    assert outlet("bbc_world") == outlet("bbc_india") == "BBC"


def pick(ids, importance=8, itn=(), category="World"):
    return Picked("t", category, "", importance, list(ids), list(itn), None, [], [])


def test_keep_needs_big_and_confirmed():
    src = {1: "bbc_world", 2: "bbc_india", 3: "guardian_world"}
    assert keep(pick([1, 3]), src)  # two outlets
    assert not keep(pick([1, 2]), src)  # one outlet, two feeds
    assert keep(pick([1], itn=[ItnItem("x", [])]), src)  # Wikipedia's editors picked it
    assert not keep(pick([1, 3], importance=7), src)  # world news needs 8
    assert keep(pick([1, 3], importance=7, category="India"), src)  # Indian news needs 7
    assert keep(pick([1], importance=7, itn=[ItnItem("x", [])]), src)
    assert not keep(pick([1, 3], importance=6, category="India"), src)


def test_relevant_needs_a_distinctive_shared_word():
    assert relevant("Tarsa", "Earthquake strikes northern Tarsa")
    assert not relevant("2026 election", "Earthquake strikes northern Tarsa")  # only stopwords
    assert not relevant("Paris", "Earthquake strikes northern Tarsa")


def test_free_licence():
    for ok in ("CC BY-SA 4.0", "CC BY 2.0", "CC0", "Public domain", "PD-US"):
        assert free_licence(ok), ok
    for bad in ("Fair use", "GFDL", "All rights reserved", ""):
        assert not free_licence(bad), bad


def test_apply_verdicts_drops_failing_sentences_bullets_and_numbers():
    c = {"one_line": "A. B.", "what_happened": ["First fact.", "Second fact."], "why_india": "",
         "why_world": "W.", "background": "Bg one. Bg two.",
         "key_numbers": [{"value": "41", "label": "dead"}, {"value": "9", "label": "made up"}]}
    cl = collect_claims(c)
    verdict = {"A.": True, "B.": False, "First fact.": True, "Second fact.": False, "W.": True,
               "Bg one.": True, "Bg two.": False, "41 dead": True, "9 made up": False}
    out, dropped = apply_verdicts(c, cl, [verdict[s] for _, _, s in cl.items])
    assert out["one_line"] == "A."
    assert out["what_happened"] == ["First fact."]
    assert out["background"] == "Bg one."
    assert out["key_numbers"] == [{"value": "41", "label": "dead"}]
    assert set(dropped) == {"B.", "Second fact.", "Bg two.", "9 made up"}


def test_ungrounded_numbers_and_banned():
    c = {"headline": "Quake kills 41", "one_line": "", "what_happened": ["It hit at 6.8 and 100 died."],
         "key_numbers": [], "why_india": "", "why_world": "", "background": ""}
    assert ungrounded_numbers(c, "magnitude 6.8 quake kills 41") == {"100"}
    assert banned_in({"why_world": "You should buy the stock now.", "what_happened": []})


def test_spelled_out_numbers_ground_digits_and_bad_tiles_go_alone():
    src = "Four Republicans joined Democrats. A woman was killed."
    c = {"headline": "", "one_line": "", "what_happened": ["4 Republicans voted no."], "why_india": "",
         "why_world": "", "background": "",
         "key_numbers": [{"value": "4", "label": "Republicans"}, {"value": "1", "label": "person killed"}]}
    c = drop_ungrounded_tiles(c, src)
    assert c["key_numbers"] == [{"value": "4", "label": "Republicans"}]
    assert ungrounded_numbers(c, src) == set()


def test_photo_candidates_prefer_places_and_skip_tangential_people():
    def page(title, desc, img):
        return WikiPage(title, desc, "", "", image_file=img)

    trump = page("Donald Trump", "President of the United States since 2025", "File:T.jpg")
    war = page("2026 Iran war", "Armed conflict", "File:W.jpg")
    tehran = page("Tehran", "Capital city of Iran", "File:Teh.jpg")
    eisenkot = page("Gadi Eisenkot", "Israeli politician and former general", "File:E.jpg")
    got = photo_candidates([trump, war], [tehran], "Iran shuts offices to save fuel")
    assert [p.title for p in got] == ["Tehran", "2026 Iran war"]  # no portrait of someone quoted
    got = photo_candidates([eisenkot], [], "Eisenkot seeks to replace Netanyahu")
    assert [p.title for p in got] == ["Gadi Eisenkot"]  # the headline is about him


def test_editor_prompt_lists_everything_with_ids():
    p = editor_prompt([Headline(7, "bbc_world", "Quake in Tarsa", "")], [ItnItem("Quake.", ["Tarsa"])], [(3, "Old")])
    assert "7. [BBC] Quake in Tarsa" in p and "0. Quake." in p and "3. Old" in p
