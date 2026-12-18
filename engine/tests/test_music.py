import json
import subprocess

import soundfile as sf

from reelforge import music
from reelforge.media import ffmpeg_bin
from reelforge.schemas import EditPlan, EffectsPlan
from reelforge.stages.render import render_clip


def test_beds_are_made_once_per_mood_and_loop(tmp_path):
    for mood in music.MOODS:
        p = music.generate(mood, tmp_path / f"{mood}.wav", seconds=8)
        data, sr = sf.read(str(p))
        assert sr == music.SR and data.shape[1] == 2
        assert 0.3 < abs(data).max() <= 0.61


def test_pick_follows_the_choice(tmp_path, monkeypatch):
    monkeypatch.setenv("REELFORGE_MUSIC_DIR", str(tmp_path / "lib"))
    monkeypatch.setattr(music, "generate", lambda mood, out, **k: out.write_bytes(b"x") or out)
    assert music.pick("off", None, "c1", tmp_path) is None
    assert music.pick("auto", "facts", "c1", tmp_path)["mood"] == "upbeat"
    assert music.pick("auto", None, "c1", tmp_path)["mood"] == "calm"
    # a library track of the mood wins over the generated bed; a track id picks that track
    lib = tmp_path / "lib"
    lib.mkdir()
    (lib / "a.mp3").write_bytes(b"x")
    (lib / "index.json").write_text(json.dumps([{"id": "t1", "file": "a.mp3", "title": "Rain", "mood": "calm",
                                                 "credit": "Someone (Pixabay)"}]))
    assert music.pick("calm", None, "c1", tmp_path)["title"] == "Rain"
    assert music.pick("t1", None, "c1", tmp_path)["credit"] == "Someone (Pixabay)"
    assert music.pick("dramatic", None, "c1", tmp_path)["title"] == "RinDrow dramatic bed"


def test_a_clip_renders_with_music_under_it(tmp_path):
    src = tmp_path / "src.mp4"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=320x180:d=6:r=30",
                    "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "6", "-c:v", "libx264", "-c:a", "aac",
                    str(src)], check=True)
    bed = music.generate("upbeat", tmp_path / "bed.wav", seconds=4)  # shorter than the clip: it loops
    plan = EditPlan(source_asset=str(src), in_=0, out=6, layout="crop", out_w=180, out_h=320,
                    crop_keyframes=[{"t": 0, "x": 70, "y": 0, "w": 100, "h": 180}],
                    effects=EffectsPlan(fade_out=False, music={"path": str(bed), "db": -12}))
    out = render_clip(plan, tmp_path / "clip.mp4")
    wav = tmp_path / "out.wav"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-i", str(out), str(wav)], check=True)
    data, sr = sf.read(str(wav))
    assert abs(len(data) / sr - 6) < 0.2
    assert abs(data[int(4.5 * sr):int(5 * sr)]).max() > 0.02   # still playing after the bed's own length
