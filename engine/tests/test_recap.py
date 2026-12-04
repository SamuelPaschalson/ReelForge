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
