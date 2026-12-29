"""Smart layouts: choosing per stretch, panel geometry, borders, render graph."""
from types import SimpleNamespace as F

from reelforge.schemas import EditPlan, Segment
from reelforge.stages.smartlayout import choose, panels_for, plan_smart
from reelforge.stages.render import build_filtergraph

P = [{"cx": 400, "cy": 400, "h": 160, "w": 120, "n": 50},
     {"cx": 960, "cy": 420, "h": 150, "w": 110, "n": 45},
     {"cx": 1500, "cy": 410, "h": 150, "w": 110, "n": 40}]


def test_choose_picks_by_who_is_there_and_who_talks():
    assert choose(P[:1], [10], "auto", False)[0] == "solo"
    assert choose(P[:2], [5, 5], "auto", False)[0] == "duo"
    assert choose(P[:2], [9, 1], "auto", False)[0] == "reaction"
    assert choose(P, [5, 5, 0], "auto", False)[0] == "trio"
    assert choose(P, [9, 0, 0], "auto", False)[0] == "context"
    assert choose(P, [5, 5, 0], "auto", True)[0] == "context"   # auto varies
    layout, ranked = choose(P[:2], [1, 9], "duo", False)
    assert layout == "duo" and ranked[0] is P[1]                 # the talker goes on top
    assert choose(P[:1], [5], "trio", False)[0] == "solo"        # lock needs its people


def test_panels_fill_the_canvas_and_borders():
    for lay in ("duo", "context", "trio"):
        ps = panels_for(lay, P, 1920, 1080, 1080, 1920)
        assert ps and ps[0].dy == 0 and max(p.dy + p.dh for p in ps) == 1920
        assert all(p.dw == 1080 and p.sx + p.sw <= 1920 and p.sy + p.sh <= 1080 for p in ps)
    wide = panels_for("context", P, 1920, 1080, 1080, 1920)[0]
    assert wide.sw > 1000                                         # the wide shot shows the room
    g = panels_for("duo", P, 1920, 1080, 1080, 1920, border="gap")
    assert g[1].dy - (g[0].dy + g[0].dh) > 0                      # a real gap between panels


def test_plan_smart_segments_and_hold():
    times = [i * 0.5 for i in range(40)]                          # 20 s
    faces = [[F(cx=p["cx"], cy=p["cy"], w=p["w"], h=p["h"], activity=(3.0 if k == (i // 8) % 2 else 0.2))
              for k, p in enumerate(P)] for i in range(40)]
    segs = plan_smart(times, faces, P, [], 20.0, 1920, 1080, 1080, 1920)
    assert segs and all(b - a >= 2.5 for a, b, _, _ in segs)
    assert {lay for _, _, lay, _ in segs} <= {"duo", "reaction", "context", "trio"}
    assert plan_smart(times, faces, P, [], 20.0, 1920, 1080, 1920, 1080) == []   # landscape: no stacking


def test_switches_snap_to_sentence_boundaries():
    # One long shot (no scene cuts): auto varies, so internal switches happen.
    times = [i * 0.5 for i in range(60)]                          # 30 s
    faces = [[F(cx=p["cx"], cy=p["cy"], w=p["w"], h=p["h"], activity=(3.0 if k == (i // 10) % 2 else 0.2))
              for k, p in enumerate(P)] for i in range(60)]
    # Sentence boundaries near, but not exactly on, the even 7 s time marks.
    bounds = [6.4, 13.6, 21.2]
    segs = plan_smart(times, faces, P, [], 30.0, 1920, 1080, 1080, 1920, boundaries=bounds)
    switch_pts = [round(a, 3) for a, _, _, _ in segs[1:]]          # where each new segment starts
    for p in switch_pts:
        assert any(abs(p - b) < 1e-6 for b in bounds), f"switch at {p} is not on a sentence boundary"
    assert all(b - a >= 2.5 for a, b, _, _ in segs)               # hold still respected


def test_boundaries_default_keeps_the_even_time_split():
    # Without boundaries the behaviour is unchanged (even 7 s marks).
    times = [i * 0.5 for i in range(40)]
    faces = [[F(cx=p["cx"], cy=p["cy"], w=p["w"], h=p["h"], activity=(3.0 if k == (i // 8) % 2 else 0.2))
              for k, p in enumerate(P)] for i in range(40)]
    assert plan_smart(times, faces, P, [], 20.0, 1920, 1080, 1080, 1920) == \
        plan_smart(times, faces, P, [], 20.0, 1920, 1080, 1080, 1920, boundaries=None)


def test_smart_render_graph_overlays_each_segment():
    ps = panels_for("context", P, 1920, 1080, 1080, 1920, border="line")
    plan = EditPlan(source_asset="s.mp4", in_=0, out=10, layout="smart", border="line",
                    crop_keyframes=[{"t": 0, "x": 0, "y": 0, "w": 608, "h": 1080}],
                    segments=[Segment(start=2, end=6, layout="context", panels=ps)])
    graph, _ = build_filtergraph(plan, True, "c.ass")
    assert "[0:v]split=3" in graph and "enable='between(t,2.000,6.000)'" in graph and "drawbox" in graph


def test_preferred_layout_still_switches_unless_stay():
    # preferred (not strict): used when it fits, mixed with others for pace
    assert choose(P, [5, 5, 0], "duo", False, strict=False)[0] == "duo"
    assert choose(P, [5, 5, 0], "duo", True, strict=False)[0] != "duo"
    assert choose(P[:1], [5], "duo", False, strict=False)[0] == "solo"
    # stay: always the chosen layout where its people are on screen
    assert choose(P, [5, 5, 0], "duo", True, strict=True)[0] == "duo"
