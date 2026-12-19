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


def _fair_project(tmp_path, cut_len, quote_s=0.0):
    import json
    from reelforge.schemas import Analysis, SourceMedia
    (tmp_path / "recap").mkdir()
    cuts, t = [], 0.0
    for i in range(int(60 / cut_len)):
        src = 100.0 + i * 40.0          # spread across the film, never contiguous
        cuts.append({"line": i, "src_start": src, "src_end": src + cut_len, "dur": cut_len})
        t += cut_len
    lines = [{"start": 0.0, "end": t - quote_s, "text": "Here the hero makes his worst choice and it costs him everything."}]
    if quote_s:
        lines.append({"start": t - quote_s, "end": t, "text": "I'm not going back.", "film": True})
    (tmp_path / "recap" / "cuts.json").write_text(json.dumps(cuts))
    (tmp_path / "recap" / "lines.json").write_text(json.dumps(lines))
    (tmp_path / "recap" / "script.json").write_text(json.dumps({"characters": ["A"]}))
    a = Analysis(source=SourceMedia(path="film.mp4", duration=5400.0, title="Some Film"))
    (tmp_path / "analysis.json").write_text(a.model_dump_json())
    return recap.fair_use_report(tmp_path)


def test_fair_use_report_scores_commentary_and_drafts_a_true_dispute(tmp_path):
    (tmp_path / "a").mkdir()
    strong = _fair_project(tmp_path / "a", 2.0)
    assert strong["label"] == "Strong" and strong["score"] >= 75
    assert strong["stats"]["excerpts"] == 30 and strong["stats"]["max_excerpt_s"] == 2.0
    assert "Some Film" in strong["dispute"] and "30 short excerpts" in strong["dispute"]
    assert (tmp_path / "a" / "recap" / "fair_use.json").exists()

    (tmp_path / "b").mkdir()
    weak = _fair_project(tmp_path / "b", 20.0, quote_s=30.0)
    assert weak["score"] < strong["score"] and weak["label"] != "Strong"
    assert weak["advice"], "weak recaps say what would make them stronger"
    assert "1 short quoted line " in weak["dispute"]


def test_strong_commentary_quotes_less_of_the_film():
    beats = recap.build_beats(600.0, [], _sents(100))
    ids = [b["id"] for b in beats][:20]
    data = {"lines": [{"text": f"Narration {i}.", "beats": [ids[i]]} for i in range(20)],
            "moments": [{"after_line": i, "beat": ids[i], "quote": f"line {i}"} for i in range(0, 20, 2)]}
    assert len(recap.clean_script(data, beats)["moments"]) == 6
    assert len(recap.clean_script(data, beats, max_moments=2)["moments"]) == 2
    assert recap.STRONG_CUT_MAX_S < recap.CUT_MAX_S


def test_language_version_translates_every_line_and_keeps_the_structure(tmp_path, monkeypatch):
    import json
    from reelforge import llm
    from reelforge.config import Config

    (tmp_path / "recap").mkdir()
    script = {"title": "The Keeper", "lines": [{"text": f"Line {i}.", "beats": [f"B{i:04d}"]} for i in range(70)],
              "moments": [{"after_line": 3, "beat": "B0003", "quote": "Run."}], "language": "English"}
    (tmp_path / "recap" / "script.json").write_text(json.dumps(script))
    calls = []

    def fake(prompt, cfg, system, schema, max_tokens=0):
        calls.append(prompt)
        n = int(prompt.split(". ")[1].split(" lines")[0])
        return {"title": "El Guardián", "lines": [f"{k + 1}. Línea traducida." for k in range(n)]}

    monkeypatch.setattr(llm, "generate_json", fake)
    cfg = Config(llm_provider="claude")
    monkeypatch.setattr(Config, "llm_enabled", property(lambda self: True))
    out = recap.translate_script(tmp_path, cfg, "Spanish", log=lambda m: None)
    assert len(calls) == 2, "60 lines per request"
    assert out["title"] == "El Guardián" and out["language"] == "Spanish"
    assert len(out["lines"]) == 70 and out["lines"][5] == {"text": "Línea traducida.", "beats": ["B0005"]}
    assert out["moments"] == script["moments"]

    monkeypatch.setattr(llm, "generate_json", lambda *a, **k: {"title": "x", "lines": ["only one"]})
    (tmp_path / "recap" / "script.json").write_text(json.dumps(script))
    import pytest
    with pytest.raises(RuntimeError, match="every line"):
        recap.translate_script(tmp_path, cfg, "French", log=lambda m: None)


def test_chinese_captions_are_cut_into_short_runs_and_voices_follow_the_language():
    from reelforge.voiceover import voice_for

    words = recap._script_words("没有人知道养蜂人回来了。")
    assert len(words) >= 3 and "".join(words) == "没有人知道养蜂人回来了。"
    assert recap._script_words("Nadie lo sabía.") == ["Nadie", "lo", "sabía."]
    assert voice_for("Spanish", "am_michael") == "em_alex"
    assert voice_for("Spanish", "ef_dora") == "ef_dora"
    assert voice_for("English", "am_fenrir") == "am_fenrir" and voice_for("English", "ef_dora") == "am_michael"
    assert voice_for("Hindi", "el:abc12345xyz") == "el:abc12345xyz"


def test_no_speech_words_and_post_titles():
    from reelforge.pipeline import clean_post_title
    from reelforge.schemas import Word
    from reelforge.stages.transcribe import is_phantom
    assert is_phantom([Word(start=0.8, end=1.3, text="you")])
    assert not is_phantom([Word(start=0, end=1, text="you"), Word(start=1, end=2, text="won")])
    assert clean_post_title("194M views · 3.2M reactions | DANCING BONINAY #cutebaby") == "DANCING BONINAY"


def test_commentary_keeps_film_short_and_under_a_fifth():
    lines = [{"text": f"l{i}", "beats": ["B0001"], "visual": "storm castle"} for i in range(12)]
    durs = [5.0] * 12
    film = [{"line": i, "src_start": i * 10.0, "src_end": i * 10.0 + 3, "dur": 3.0} for i in range(12)]
    cuts = recap.commentary_cuts(lines, durs, film)
    assert abs(sum(c["dur"] for c in cuts) - 60.0) < 0.05             # fills the narration exactly
    assert recap.footage_share(cuts) <= recap.COMMENTARY_FILM_SHARE + 1e-6
    assert all(c["dur"] <= recap.COMMENTARY_FILM_MAX_S for c in cuts if not c.get("own"))
    assert all(c["query"] == "storm castle" for c in cuts if c.get("own"))


def test_commentary_script_asks_for_analysis_cards_and_no_moments(tmp_path, monkeypatch):
    import json
    from reelforge.config import Config
    from reelforge.schemas import Analysis, SourceMedia, Sentence
    sents = [Sentence(start=i * 6.0, end=i * 6.0 + 4, text=f"Line {i} is said here.") for i in range(30)]
    ana = Analysis(source=SourceMedia(path="x.mp4", duration=200.0, title="Film"), sentences=sents)
    (tmp_path / "analysis.json").write_text(ana.model_dump_json(), encoding="utf-8")
    seen = {}

    def fake(prompt, cfg, system, schema, max_tokens=0, progress=None):
        seen["system"], seen["schema"] = system, schema
        return {"title": "T", "characters": [], "outline": [], "lines": [
            {"text": "Why the king lied matters.", "beats": ["B0001"], "card": "The lie that started it", "visual": "crown gold"}],
            "moments": [{"after_line": 0, "beat": "B0001", "quote": "Line 0"}]}
    import reelforge.llm as llm
    monkeypatch.setattr(llm, "generate_json", fake)
    cfg = Config(anthropic_api_key="k", llm_provider="claude")
    script = recap.write_script(tmp_path, cfg, strength="commentary", log=lambda m: None)
    assert "Commentary mode is on" in seen["system"]
    assert "card" in seen["schema"]["properties"]["lines"]["items"]["required"]
    assert script["strength"] == "commentary" and script["moments"] == []
    assert script["lines"][0]["card"] == "The lie that started it" and script["lines"][0]["visual"] == "crown gold"


def test_a_commentary_recap_renders_with_its_own_scenes(tmp_path, monkeypatch):
    import json
    import subprocess
    import numpy as np
    import soundfile as sf
    from reelforge.media import ffmpeg_bin, ffprobe_bin
    from reelforge.schemas import Analysis, SourceMedia
    from reelforge import voiceover as vo
    from reelforge.stages import broll
    film = tmp_path / "film.mp4"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=320x180:d=40:r=30",
                    "-f", "lavfi", "-i", "sine=d=40", "-shortest", "-c:v", "libx264", "-c:a", "aac", str(film)], check=True)
    ana = Analysis(source=SourceMedia(path=str(film), duration=40.0, width=320, height=180, has_audio=True))
    (tmp_path / "analysis.json").write_text(ana.model_dump_json(), encoding="utf-8")
    out = tmp_path / "recap"
    out.mkdir()
    beats = [{"id": f"B{i + 1:04d}", "start": i * 5.0, "end": i * 5.0 + 5, "text": "x", "tag": ""} for i in range(8)]
    lines = [{"text": f"Line {i}.", "beats": [f"B{i + 1:04d}"], "card": f"Point {i}", "visual": "storm castle"} for i in range(6)]
    (out / "beats.json").write_text(json.dumps(beats), encoding="utf-8")
    (out / "script.json").write_text(json.dumps({"title": "T", "lines": lines, "moments": [], "strength": "commentary"}), encoding="utf-8")

    def fake_voice(texts, wav, voice=None, speed=1.0, log=None, pauses=None, **kw):
        sf.write(str(wav), np.zeros(24000 * 4 * len(texts), dtype="float32"), 24000)
        return [(i * 4.0, i * 4.0 + 4.0) for i in range(len(texts))]
    monkeypatch.setattr(vo, "synthesize_lines", fake_voice)
    monkeypatch.setattr(broll, "available", lambda: False)   # cards, no network
    final = recap.assemble(tmp_path, log=lambda m: None)
    dur = float(subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(final)],
                               capture_output=True, text=True).stdout)
    assert abs(dur - 24.0) < 0.5
    cards = json.loads((out / "texts.json").read_text(encoding="utf-8"))
    assert [c["text"] for c in cards][:2] == ["Point 0", "Point 1"]
    cuts = json.loads((out / "cuts.json").read_text(encoding="utf-8"))
    assert recap.footage_share(cuts) <= 0.21


def test_the_report_counts_only_film_in_a_commentary_recap(tmp_path, monkeypatch):
    test_a_commentary_recap_renders_with_its_own_scenes(tmp_path, monkeypatch)
    r = recap.fair_use_report(tmp_path)
    assert r["stats"]["commentary"] is True and r["stats"]["film_on_screen"] <= 0.21


def test_recap_shorts_get_a_copy_without_captions_cards_or_logo(tmp_path, monkeypatch):
    import copy
    from types import SimpleNamespace
    from reelforge import pipeline

    fx = SimpleNamespace(texts=[{"text": "Point"}], hook_title="Title", progress_bar=True,
                         watermark_image="logo.png", overlays=object(), loop=True, music={"path": "m.wav"})
    plan = SimpleNamespace(effects=fx)
    plan.model_copy = lambda deep=False: copy.deepcopy(plan)
    seen = {}

    def fake_render(p, out, ass_path=None, has_audio=True, progress=None, np_ass_path=None):
        seen.update(plan=p, out=out, ass=ass_path)
    monkeypatch.setattr(pipeline, "render_clip", fake_render)
    pipeline._render_clean_copy(plan, tmp_path / "clip_01.mp4", True, lambda m: None, "clip_01")
    e = seen["plan"].effects
    assert seen["out"].name == "clip_01.clean.mp4" and seen["ass"] is None
    assert e.texts == [] and e.hook_title is None and not e.progress_bar and e.watermark_image is None and e.overlays is None
    assert e.music == {"path": "m.wav"}  # voice, music and footage stay
    assert plan.effects.hook_title == "Title"  # the recap itself keeps everything


def test_studio_next_scene_uses_other_footage_and_stock_replaces_film():
    beats = [{"id": f"B{i}", "start": i * 10.0, "end": i * 10.0 + 10} for i in range(6)]
    lines = [{"text": "One.", "beats": ["B0"]}, {"text": "Two.", "beats": ["B1"], "shot": "next"},
             {"text": "The castle burns tonight.", "beats": ["B2"], "shot": "stock"}]
    cuts = recap.plan_cuts(lines, [4.0, 4.0, 4.0], beats)
    two = [c for c in cuts if c["line"] == 1]
    assert two and all(not (10.0 <= c["src_start"] < 20.0) for c in two)   # not its own beat B1
    out = recap.stock_lines(lines, [4.0, 4.0, 4.0], cuts)
    three = [c for c in out if c["line"] == 2]
    assert three and all(c.get("own") for c in three) and abs(sum(c["dur"] for c in three) - 4.0) < 0.05
    assert "castle" in three[0]["query"]
    assert [c for c in out if c["line"] == 0] == [c for c in cuts if c["line"] == 0]
