"""Sound effects (smart placement, manual, bank files) and brand kit overlays."""
from reelforge.schemas import EditPlan, EffectsPlan, NowPlaying, Outro, OverlayPlan, Sticker
from reelforge.stages import sfx
from reelforge.stages.render import build_filtergraph


def _plan(**fx):
    return EditPlan(source_asset="s.mp4", in_=10, out=40, layout="crop",
                    crop_keyframes=[{"t": 0, "x": 0, "y": 0, "w": 608, "h": 1080}],
                    effects=EffectsPlan(**fx))


def _words(n=40):
    return [(i * 0.7, i * 0.7 + 0.5, f"word{i}") for i in range(n)]


def test_emphasis_finds_the_loud_punchy_words_and_spaces_them():
    words = _words()
    words[10] = (7.0, 7.5, "never!")
    words[11] = (7.7, 8.2, "crazy")
    words[30] = (21.0, 21.5, "million")
    loud = [-30.0] * len(words)
    loud[10], loud[11], loud[30] = -14.0, -15.0, -16.0
    loud[1] = -5.0                          # loud but inside the hook window
    got = sfx.emphasis_moments(words, loud, 28)
    times = [t for t, _ in got]
    assert times[0] == 7.0 and 21.0 in times
    assert 7.7 not in times                 # too close to 7.0
    assert all(t >= 1.5 for t in times)
    assert sfx.emphasis_moments(words, loud[:-1], 28) == []   # mismatched input is ignored


def test_punchy_intensifies_the_strongest_moment_and_keeps_it_clean():
    ev = sfx.plan_events("punchy", 30, True, [7.1, 12.0], [6.9], emphasis=[(7.0, 3.0), (20.0, 2.0)])
    assert (7.0, "intensify") in ev and (20.0, "boom") in ev
    assert not any(k in ("pop", "whoosh") and 5.7 < t < 7.8 for t, k in ev)
    subtle = sfx.plan_events("subtle", 30, False, [], [], emphasis=[(7.0, 3.0)])
    assert subtle == [(7.0, "boom")]
    assert sfx.zoom_moments(ev) == [7.0]


def test_manual_sounds_are_in_source_time_and_validated():
    ev = sfx.manual_events([{"t": 15.0, "kind": "boom"}, {"t": 12.5, "kind": "intensify"},
                            {"t": 99, "kind": "boom"}, {"t": 14, "kind": "nope"}, {"x": 1}], clip_in=10, duration=30)
    assert ev == [(2.5, "intensify"), (5.0, "boom")]


def test_intensify_expands_to_a_riser_into_a_boom_plus_zoom():
    plan = _plan(sfx="off", sfx_events=[(0.5, "intensify")])
    graph, _ = build_filtergraph(plan, True, None)
    assert "atrim=start=0.650" in graph       # the riser starts early, so it's trimmed to fit
    assert "zoompan=" in graph and "between(it,0.500" in graph
    assert f"volume={sfx.MANUAL_LEVEL * sfx.SOUNDS['boom'][2]:.2f}" in graph


def test_bank_files_are_used_as_inputs_and_split_for_repeats():
    parts, labels = sfx.filter_parts([(1.0, "boom"), (5.0, "boom"), (8.0, "ding")], 0.5, {"boom": 3})
    g = ";".join(parts)
    assert "[3:a]asplit=2" in g and "aevalsrc" in g     # ding has no input: synthesised
    assert len(labels) == 3


def test_now_playing_stickers_and_outro_in_the_graph():
    ov = OverlayPlan(now_playing=NowPlaying(title="Praise medley", subtitle="Agatha", controls=True),
                     stickers=[Sticker(path="x.gif", position="bl", show="start")],
                     outro=Outro(path="o.png", seconds=2))
    plan = _plan(overlays=ov)
    graph, audio = build_filtergraph(plan, True, "c.ass", None, {"stickers": [1], "outro": 2}, "c.np.ass")
    assert "[0:a]asplit=2[a0][anp]" in graph and "showfreqs" in graph and "alphamerge" in graph
    assert "[1:v]scale=" in graph and "enable='lte(t,5.000)'" in graph
    assert graph.index("ass=c.np.ass") < graph.index("ass=c.ass")      # captions on top
    assert "concat=n=2:v=1:a=1[v][a]" in graph and "[am0]" in graph and audio


def test_now_playing_ass_has_title_and_buttons(tmp_path):
    from reelforge.stages.overlay import now_playing_ass

    p = now_playing_ass(NowPlaying(title="My {show}", subtitle="Ep 4", controls=True), 1080, 1920, 20, tmp_path / "n.ass")
    text = p.read_text(encoding="utf-8")
    assert "MY (SHOW)" in text and "Ep 4" in text and text.count(r"\p1") >= 9


def test_qa_expects_the_outro_length():
    plan = _plan(overlays=OverlayPlan(outro=Outro(path="o.png", seconds=2.5)))
    assert plan.effects.overlays.outro_s == 2.5
