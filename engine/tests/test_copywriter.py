import json

from reelforge import copywriter
from reelforge.config import Config


def _project(tmp_path, transcript):
    (tmp_path / "manifest.json").write_text(json.dumps({
        "source": {"title": "GTA 6 Trailer 3"},
        "clips": [{"id": "clip_01", "start": 0, "end": 20, "transcript": transcript}]}), encoding="utf-8")


def test_three_titles_thumbnail_text_and_the_lane(tmp_path, monkeypatch):
    _project(tmp_path, "Look at the map, it's twice the size of Los Santos.")
    seen = {}

    def fake(prompt, cfg, system, schema, max_tokens=0, progress=None):
        seen["prompt"] = prompt
        assert "titles" in schema["required"]
        return {"title": "The GTA 6 map is huge", "caption": "Twice the size.", "hashtags": ["#gta6"], "tags": ["gta 6"],
                "titles": [{"title": "Is the GTA 6 map really twice as big?", "angle": "Curiosity"},
                           {"title": "The GTA 6 map is twice Los Santos", "angle": "Bold claim"},
                           {"title": "Is the GTA 6 map really twice as big?", "angle": "dupe"}],
                "thumbnail": ["2X BIGGER", "NEW MAP"]}
    import reelforge.llm as llm
    monkeypatch.setattr(llm, "generate_json", fake)
    out = copywriter.write_copy(tmp_path, "clip_01", "youtube", Config(anthropic_api_key="k", llm_provider="claude"), lane="GTA 6 news")
    assert "Channel lane: GTA 6 news" in seen["prompt"]
    assert [t["angle"] for t in out["titles"]] == ["Curiosity", "Bold claim"]   # duplicates dropped
    assert out["thumbnail"] == ["2X BIGGER", "NEW MAP"]


def test_a_clip_with_no_speech_is_written_from_the_title(tmp_path, monkeypatch):
    _project(tmp_path, "")
    seen = {}

    def fake(prompt, cfg, system, schema, max_tokens=0, progress=None):
        seen["prompt"] = prompt
        return {"title": "T", "caption": "C", "hashtags": [], "tags": [], "titles": [], "thumbnail": []}
    import reelforge.llm as llm
    monkeypatch.setattr(llm, "generate_json", fake)
    copywriter.write_copy(tmp_path, "clip_01", "youtube", Config(anthropic_api_key="k", llm_provider="claude"))
    assert "Nobody speaks in this clip" in seen["prompt"]
