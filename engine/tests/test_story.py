"""Story videos: scripts become scenes, scenes become shots, and the request survives retries."""
import json

from reelforge import story
from reelforge.config import Config


def test_your_own_script_splits_into_scenes_without_ai():
    sc = story.split_script("Honey never spoils. Archaeologists found it in tombs. Why? Bees remove the water.\nThen they seal it.")
    assert [s["text"] for s in sc] == ["Honey never spoils. Archaeologists found it in tombs.", "Why? Bees remove the water.", "Then they seal it."]
    assert sc[0]["visual"] and all(s["heading"] == "" for s in sc)


def test_scenes_from_the_ai_are_cleaned():
    got = story.clean_scenes([{"text": "  A  line ", "visual": "City, at NIGHT!! now please", "heading": "x" * 80}, {"text": ""}, "junk"])
    assert got == [{"text": "A line", "visual": "city at night now", "heading": "x" * 50}]


def test_shots_are_about_three_seconds_and_cover_the_scene():
    for length in (1.2, 3.0, 4.1, 7.9, 12.34):
        shots = story.shot_lengths(length)
        assert abs(sum(shots) - length) < 0.01 and all(s <= story.SHOT_MAX_S + 0.01 for s in shots)
    assert len(story.shot_lengths(9.0)) == 3


def test_the_script_is_written_once_per_request(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr("reelforge.llm.generate_json", lambda *a, **k: calls.append(a[0]) or
                        {"title": "Why honey lasts", "scenes": [{"text": "Honey never spoils.", "visual": "honey jar", "heading": "Forever food"}]})
    cfg = Config()
    monkeypatch.setattr(Config, "llm_enabled", property(lambda self: True))
    a = story.write_script(tmp_path, cfg, topic="why honey never spoils", minutes=1, style="facts")
    b = story.write_script(tmp_path, cfg, topic="why honey never spoils", minutes=1, style="facts")
    assert a == b and len(calls) == 1 and "about 150 words" in calls[0] and "Fast facts" in calls[0]
    assert json.loads((tmp_path / "story" / "script.json").read_text())["scenes"][0]["heading"] == "Forever food"
    story.write_script(tmp_path, cfg, topic="why honey never spoils", minutes=3, style="facts")
    assert len(calls) == 2, "a different request writes a new script"


def test_a_topic_needs_an_ai_key(tmp_path, monkeypatch):
    import pytest
    monkeypatch.setattr(Config, "llm_enabled", property(lambda self: False))
    with pytest.raises(RuntimeError, match="needs an AI key"):
        story.write_script(tmp_path, Config(), topic="anything")


def test_plain_scenes_render(tmp_path):
    from reelforge.media import probe
    story._card(tmp_path / "c.mp4", 180, 320, 1.5, 2)
    m = probe(tmp_path / "c.mp4")
    assert (m.width, m.height) == (180, 320) and abs(m.duration - 1.5) < 0.1
