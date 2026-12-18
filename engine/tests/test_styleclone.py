from reelforge.styleclone import aspect_of, to_settings

SEEN = {"caption_style": "karaoke", "caption_position": "lower", "words_per_caption": 2, "title_card": True,
        "progress_bar": False, "punch_in_zooms": False, "layout": "full", "summary": "Lower karaoke captions."}


def test_aspect_from_the_video_size():
    assert aspect_of(1080, 1920) == "9:16" and aspect_of(1080, 1350) == "4:5"
    assert aspect_of(1080, 1080) == "1:1" and aspect_of(1920, 1080) == "16:9"


def test_pace_sets_the_edit_intensity_and_captions_follow_what_was_seen():
    calm = to_settings(SEEN, 4, 1080, 1920)
    assert calm["intensity"] == 1 and calm["captionStyle"] == "karaoke" and calm["captionY"] == 0.7
    assert calm["captionAnimation"] == "pop" and calm["hookTitle"] and not calm["progressBar"]
    assert to_settings(SEEN, 12, 1080, 1920)["intensity"] == 2
    assert to_settings({**SEEN, "punch_in_zooms": True}, 14, 1080, 1920)["intensity"] == 3
    none = to_settings({**SEEN, "caption_style": "none", "layout": "split"}, 30, 1920, 1080)
    assert none["burnCaptions"] is False and none["reframe"] == "split" and none["aspect"] == "16:9"


def test_shots_join_flash_cuts_and_stay_under_the_cap():
    from reelforge.styleclone import shots_of
    assert shots_of([0.3, 1.0, 1.4, 3, 3.2, 6, 9], 12) == [(0.0, 1.4), (1.4, 3.2), (3.2, 6), (6, 9), (9, 12)]
    many = shots_of([i * 1.0 for i in range(1, 40)], 40, max_shots=14)
    assert len(many) == 14 and many[0][0] == 0 and many[-1][1] == 40
    assert all(a[1] == b[0] for a, b in zip(many, many[1:])), "no gaps"


def test_breakdown_and_remake_plan_from_one_look(tmp_path, monkeypatch):
    import subprocess
    from reelforge import styleclone
    from reelforge.config import Config
    from reelforge.media import ffmpeg_bin
    from reelforge.schemas import Word

    src = tmp_path / "ref.mp4"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=180x320:d=9:r=30",
                    "-f", "lavfi", "-i", "sine=d=9", "-shortest", "-c:v", "libx264", "-c:a", "aac", str(src)], check=True)
    monkeypatch.setattr("reelforge.stages.analyze.detect_scene_cuts", lambda p: [2.0, 5.0])

    class A:
        words = [Word(start=0.2, end=0.6, text="Stop"), Word(start=0.7, end=1.2, text="scrolling."),
                 Word(start=5.5, end=6.0, text="Here's"), Word(start=6.1, end=6.4, text="why.")]
    monkeypatch.setattr("reelforge.stages.transcribe.transcribe", lambda *a, **k: A())
    asked = {}

    def fake_vision(cfg, images, prompt, schema=None, max_tokens=800):
        asked.update(n=len(images), prompt=prompt, schema=schema)
        return {**SEEN, "hook": "A direct order to the viewer.", "structure": "order, demo, reveal",
                "shots": [{"role": "hook", "seen": "face close", "camera": "close-up, static", "overlay": "STOP", "why": "direct"},
                          {"role": "build", "seen": "hands", "camera": "top-down", "overlay": "", "why": "shows the process"},
                          {"role": "nonsense", "seen": "result", "camera": "wide", "overlay": "", "why": "payoff"}],
                "plan": [{"ref": 1, "seconds": 2, "show": "Your croissant cut in half", "say": "Don't buy croissants yet.", "text": "WAIT"},
                         {"ref": 9, "seconds": 3.04, "show": "Folding butter", "say": "", "text": ""}]}
    monkeypatch.setattr(styleclone, "_vision", fake_vision)
    r = styleclone.breakdown(str(src), tmp_path / "work", Config(), topic="my bakery's croissants")
    bd = r["breakdown"]
    assert asked["n"] == 3 and "1. 0.0-2.0s: 'Stop scrolling.'" in asked["prompt"] and "my bakery's croissants" in asked["prompt"]
    assert "Never reuse the reference's words" in asked["prompt"]
    assert [s["role"] for s in bd["shots"]] == ["hook", "build", "other"]
    assert bd["shots"][2]["said"] == "Here's why." and bd["avgShotS"] == 3.0
    assert bd["plan"][1]["ref"] is None and bd["plan"][1]["seconds"] == 3.0
    assert r["captionStyle"] == "karaoke" and r["broll"] == "light"
    assert "say: \"Don't buy croissants yet.\"" in r["shotList"] and "Your video: my bakery's croissants" in r["shotList"]


def test_strict_schema_closes_every_object():
    from reelforge.styleclone import BREAKDOWN_SCHEMA, _strict
    s = _strict(BREAKDOWN_SCHEMA)
    assert s["additionalProperties"] is False
    assert s["properties"]["shots"]["items"]["additionalProperties"] is False
