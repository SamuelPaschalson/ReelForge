from reelforge import recap


def _sents(n, step=6.0):
    return [{"start": i * step, "end": i * step + 4, "text": f"line {i}."} for i in range(n)]


def test_beats_cover_film_within_limits():
    beats = recap.build_beats(300.0, [10, 12, 50, 51.5, 200], _sents(50))
    assert beats[0]["start"] == 0 and abs(beats[-1]["end"] - 300) < 1e-6
    for a, b in zip(beats, beats[1:]):
        assert abs(a["end"] - b["start"]) < 1e-6
    assert all(b["end"] - b["start"] <= recap.BEAT_MAX_S + 0.5 for b in beats)
    assert "line 0." in beats[0]["text"]


def test_clean_script_filters_bad_beats():
    beats = recap.build_beats(120.0, [], _sents(20))
    data = {"title": "T", "lines": [{"text": " Hello  there. ", "beats": ["B0001", "b2", "B9999"]}, {"text": "", "beats": []}]}
    s = recap.clean_script(data, beats)
    assert s["lines"] == [{"text": "Hello there.", "beats": ["B0001", "B0002"]}]


def test_plan_cuts_fills_each_line_and_never_reuses():
    beats = recap.build_beats(600.0, [], _sents(100))
    lines = [{"text": "a", "beats": ["B0003"]}, {"text": "b", "beats": ["B0003", "B0010"]}, {"text": "c", "beats": []}]
    durs = [7.0, 5.0, 4.0]
    cuts = recap.plan_cuts(lines, durs, beats)
    for li, d in enumerate(durs):
        assert abs(sum(c["dur"] for c in cuts if c["line"] == li) - d) < 0.01
    spans = sorted((c["src_start"], c["src_end"]) for c in cuts)
    for (a1, b1), (a2, b2) in zip(spans, spans[1:]):
        assert b1 <= a2 + 1e-6
    assert all(c["dur"] <= recap.CUT_MAX_S + recap.CUT_MIN_S for c in cuts)


def test_beats_are_tagged_from_cuts_and_talk():
    beats = [{"id": "B0001", "start": 0.0, "end": 10.0, "text": "a"}, {"id": "B0002", "start": 10.0, "end": 20.0, "text": ""}]
    sents = [{"start": 0.5, "end": 9.5, "text": "lots of talking here"}]
    recap.tag_beats(beats, [11, 12.5, 14, 15.5, 17, 18.5], sents, None)
    assert beats[0]["tag"] == ""
    assert "action" in beats[1]["tag"] and "no talking" in beats[1]["tag"]


def test_moments_are_found_in_the_dialogue_and_spaced_out():
    beats = recap.build_beats(120.0, [], _sents(20))
    data = {"title": "T", "characters": [{"name": "Ann", "who": "the hero"}], "outline": ["setup"],
            "lines": [{"text": f"Line {i}.", "beats": [beats[0]["id"]]} for i in range(5)],
            "moments": [{"after_line": 1, "beat": beats[0]["id"], "quote": "Line 0"},
                        {"after_line": 2, "beat": beats[0]["id"], "quote": "too close"},
                        {"after_line": 3, "beat": beats[0]["id"], "quote": "words nobody said"}]}
    s = recap.clean_script(data, beats)
    assert [m["after_line"] for m in s["moments"]] == [1, 3]          # the one right after is dropped
    assert s["characters"][0]["name"] == "Ann" and s["outline"] == ["setup"]
    found = recap.locate_moments(s["moments"], beats, _sents(20))
    assert len(found) == 1 and found[0]["after_line"] == 1 and found[0]["end"] > found[0]["start"]


def test_moment_footage_and_silence_go_after_their_line():
    cuts = [{"line": 0, "src_start": 0, "src_end": 2, "dur": 2}, {"line": 1, "src_start": 5, "src_end": 7, "dur": 2}]
    spans = [(0.0, 2.0), (2.0, 4.0)]
    m = [{"after_line": 0, "start": 30.0, "end": 33.0, "text": "Get out."}]
    out, lines, film, sil = recap.with_moments(cuts, spans, m)
    assert [c.get("moment", False) for c in out] == [False, True, False]
    assert lines == [(0.0, 2.0), (5.0, 7.0)] and film == [{"text": "Get out.", "start": 2.0, "end": 5.0}]
    assert sil == [(2.0, 3.0)]


def test_narrator_pauses_before_a_turn():
    p = recap.line_pauses(["He won.", "But it cost him.", "Why?", "The end."])
    assert p[0] > p[1] and p[2] > p[3]


def test_recap_mode_passes_the_settings_check():
    from reelforge.config import Config
    cfg = Config(); cfg.mode = "recap"
    cfg.validate()
