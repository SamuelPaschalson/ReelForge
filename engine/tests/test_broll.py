"""B-roll: where cutaways go, what they search for, and that they render under the captions."""
import subprocess

from reelforge.media import ffmpeg_bin, ffprobe_bin
from reelforge.schemas import EditPlan, EffectsPlan
from reelforge.stages import broll
from reelforge.stages.render import build_filtergraph, render_clip


def test_search_words_are_the_concrete_ones():
    assert broll.heuristic_query("So basically we drove across the desert in an old truck") == "desert truck"
    assert broll.heuristic_query("I mean, you know, it is what it is") is None


def test_cutaways_skip_the_hook_and_the_end_and_stay_apart():
    sents = [(0.0, 2.5, "Nobody expected the volcano to erupt"),
             (2.6, 6.0, "The village below was full of tourists and market stalls"),
             (6.1, 8.0, "Ash covered every rooftop and car"),
             (8.2, 12.0, "Helicopters circled over the burning forest"),
             (12.1, 14.5, "I think that is wild honestly"),
             (14.6, 19.0, "Rescue boats crossed the harbour at night"),
             (19.1, 20.0, "Crazy.")]
    got = broll.pick_moments(sents, 20.0, hook_s=2.8, level="more")
    assert got and all(m["t"] >= 3.2 for m in got), "never over the hook title"
    assert all(m["t"] + m["d"] <= 19.0 for m in got), "never in the last second"
    assert all(1.6 <= m["d"] <= 3.0 for m in got)
    ts = [m["t"] for m in got]
    assert all(b - a >= 4.0 for a, b in zip(ts, ts[1:]))
    assert broll.pick_moments(sents, 20.0, level="off") == []
    assert len(broll.pick_moments(sents, 20.0, level="light")) == 1


def test_editor_choices_replace_the_automatic_ones(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(broll, "fetch", lambda q, w, h, d, avoid=None, log=None: calls.append(q) or
                        {"path": str(tmp_path / f"{q}.mp4"), "source": "pexels", "id": q, "query": q})
    sents = [(3.0, 6.0, "The mountain road was covered in snow")]
    auto = broll.plan_for_clip(sents, 20, 0, "light", {}, 1080, 1920, tmp_path)
    assert [b["query"] for b in auto] == ["road snow"]
    assert broll.plan_for_clip(sents, 20, 0, "light", {"The mountain road was covered in snow": "snowy road"},
                               1080, 1920, tmp_path)[0]["query"] == "snowy road"
    assert broll.plan_for_clip(sents, 20, 0, "light", {"The mountain road was covered in snow": ""},
                               1080, 1920, tmp_path) == [], "the AI said nothing visual fits"
    mine = broll.plan_for_clip(sents, 20, 0, "light", {}, 1080, 1920, tmp_path,
                               overrides=[{"t": 9, "query": "city lights"}, {"t": 12, "query": ""}])
    assert [(b["t"], b["query"]) for b in mine] == [(9.0, "city lights")]
    assert broll.plan_for_clip(sents, 20, 0, "light", {}, 1080, 1920, tmp_path, overrides=[]) == []


def test_cutaways_are_drawn_before_the_captions():
    plan = EditPlan(source_asset="s.mp4", in_=10, out=40, layout="crop",
                    crop_keyframes=[{"t": 0, "x": 0, "y": 0, "w": 608, "h": 1080}],
                    effects=EffectsPlan(broll=[{"t": 4, "d": 2.5, "path": "b.mp4"}]))
    graph, _ = build_filtergraph(plan, True, "c.ass", None, {"broll": [1]})
    assert "setpts=PTS-STARTPTS+4.000/TB" in graph and "between(t,4.000,6.500)" in graph
    assert graph.index("[bro0]") < graph.index("ass=c.ass")


def test_a_clip_renders_with_a_cutaway(tmp_path):
    src, stock = tmp_path / "src.mp4", tmp_path / "stock.mp4"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=320x180:d=8:r=30",
                    "-f", "lavfi", "-i", "sine=d=8", "-shortest", "-c:v", "libx264", "-c:a", "aac", str(src)], check=True)
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=180x320:d=4:r=30",
                    "-c:v", "libx264", str(stock)], check=True)
    plan = EditPlan(source_asset=str(src), in_=0, out=6, layout="crop", out_w=180, out_h=320,
                    crop_keyframes=[{"t": 0, "x": 70, "y": 0, "w": 100, "h": 180}],
                    effects=EffectsPlan(fade_out=False, broll=[{"t": 2, "d": 2, "path": str(stock)}]))
    out = render_clip(plan, tmp_path / "clip.mp4")

    def colour_at(t):
        raw = subprocess.run([ffmpeg_bin(), "-v", "error", "-ss", str(t), "-i", str(out), "-frames:v", "1",
                              "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
        return raw[0], raw[2]
    r, b = colour_at(1.0)
    assert r > 150 and b < 80, "the speaker before the cutaway"
    r, b = colour_at(3.0)
    assert b > 150 and r < 80, "stock footage during it"
    r, b = colour_at(5.0)
    assert r > 150 and b < 80, "back to the speaker"
    dur = float(subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)],
                               capture_output=True, text=True).stdout)
    assert abs(dur - 6) < 0.2
