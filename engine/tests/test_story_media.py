import subprocess
from pathlib import Path

from reelforge import story
from reelforge.media import ffmpeg_bin, ffprobe_bin


def _scenes(n):
    return [{"text": f"Line number {i} of the story.", "visual": "x", "heading": ""} for i in range(n)]


def _files(tmp_path, k):
    out = []
    for i in range(k):
        p = tmp_path / f"m{i}.png"
        p.write_bytes(b"x")
        out.append({"path": str(p), "kind": "image"})
    return out


def test_auto_spreads_in_order_and_fills_gaps(tmp_path):
    media = _files(tmp_path, 3)
    placed = story.place_media(_scenes(6), media)
    names = [Path(p[0]["path"]).name for p in placed]
    assert names[0] == "m0.png" and names[2] == "m1.png" and names[4] == "m2.png"
    assert all(placed)                      # 3 items for 6 scenes: gaps filled with yours, no stock


def test_few_items_leave_stock_scenes(tmp_path):
    placed = story.place_media(_scenes(9), _files(tmp_path, 1))
    assert sum(1 for p in placed if p) == 1  # 1 item for 9 scenes: the rest stay stock


def test_pinned_line_goes_on_the_scene_reading_it(tmp_path):
    script = "The brewery stood tall. A vat burst open. Beer filled the street. Eight people died."
    scenes = [{"text": "The brewery stood tall. A vat burst open.", "visual": "x", "heading": ""},
              {"text": "Beer filled the street. Eight people died.", "visual": "x", "heading": ""}]
    media = _files(tmp_path, 1)
    media[0]["line"] = 2
    placed = story.place_media(scenes, media, script)
    assert placed[1] and placed[1][0]["path"] == media[0]["path"]


def test_missing_files_are_ignored(tmp_path):
    placed = story.place_media(_scenes(3), [{"path": str(tmp_path / "gone.png")}])
    assert not any(placed)


def _shot(tmp_path, size, k, dur=1.2):
    src = tmp_path / f"src_{size}.png"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc=s={size}:d=1", "-frames:v", "1", str(src)],
                   check=True)
    out = tmp_path / f"shot_{size}_{k}.mp4"
    story._motion(src, out, 360, 640, dur, k)
    r = subprocess.run([ffprobe_bin(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,nb_frames",
                        "-of", "csv=p=0", str(out)], capture_output=True, text=True, check=True)
    return [int(x) for x in r.stdout.strip().split(",")]


def test_zoom_shot_has_frame_size_and_length(tmp_path):
    for k in range(4):
        assert _shot(tmp_path, "600x900", k) == [360, 640, 36]


def test_wide_picture_pans(tmp_path):
    assert _shot(tmp_path, "1600x900", 0) == [360, 640, 36]


def test_clip_loops_to_fill_the_shot(tmp_path):
    src = tmp_path / "c.mp4"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=640x360:d=0.5:r=30", str(src)], check=True)
    out = tmp_path / "clip.mp4"
    story._motion(src, out, 360, 640, 1.5, 0)
    r = subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)],
                       capture_output=True, text=True, check=True)
    assert abs(float(r.stdout) - 1.5) < 0.1


def test_strip_metadata_drops_tags(tmp_path):
    src = tmp_path / "tagged.jpg"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=320x240:d=1", "-frames:v", "1",
                    "-metadata", "comment=made with SomeGenerator", "-metadata", "artist=Someone", str(src)], check=True)
    clip = tmp_path / "tagged.mp4"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=320x240:d=1:r=30",
                    "-metadata", "comment=made with SomeGenerator", "-metadata", "location=+51.51-000.13/", str(clip)], check=True)
    for f in (src, clip):
        out = tmp_path / f"clean{f.suffix}"
        story.strip_metadata(f, out)
        r = subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "format_tags:stream_tags", "-of", "json", str(out)],
                           capture_output=True, text=True, check=True)
        assert "SomeGenerator" not in r.stdout and "51.51" not in r.stdout and "Someone" not in r.stdout
        assert "SomeGenerator" not in out.read_bytes().decode("latin-1")


def test_fades_only_next_to_your_media():
    shots = [{"d": 3.0, "own": False}, {"d": 3.0, "own": False}, {"d": 4.0, "own": True}, {"d": 0.8, "own": True}]
    f = story.fade_plan(shots)
    assert f[0] == 0.0 and f[1] == 0.0          # stock to stock: hard cut
    assert f[2] == story.FADE_S                 # into your image: full fade
    assert 0 < f[3] <= 0.4 * 0.8 + 1e-9         # quick line: shorter fade


def test_join_keeps_slot_timing(tmp_path):
    parts = tmp_path / "parts"
    parts.mkdir()
    shots = [{"d": 1.0, "own": True}, {"d": 1.5, "own": True}, {"d": 1.0, "own": False}]
    for k, sh in enumerate(shots):
        subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc=s=180x320:r=30:d={sh['d'] + story.FADE_S}",
                        "-pix_fmt", "yuv420p", str(parts / f"{k:04d}.mp4")], check=True)
    out = tmp_path / "footage.mp4"
    story.join_shots(parts, shots, out)
    r = subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)],
                       capture_output=True, text=True, check=True)
    assert abs(float(r.stdout) - 3.5) < 0.1


def _clip(tmp_path, name, audio):
    p = tmp_path / name
    args = [ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=160x90:r=30:d=3"]
    if audio:
        args += ["-f", "lavfi", "-i", audio, "-shortest"]
    subprocess.run(args + ["-pix_fmt", "yuv420p", str(p)], check=True)
    return p


def test_clip_sound_choices(tmp_path):
    assert story.clip_sound(_clip(tmp_path, "mute.mp4", None)) == "off"                                  # no audio track
    assert story.clip_sound(_clip(tmp_path, "quiet.mp4", "anullsrc=r=48000:cl=stereo:d=3")) == "off"     # silent
    assert story.clip_sound(_clip(tmp_path, "rain.mp4", "anoisesrc=d=3:c=pink:a=0.3")) == "ambient"      # background sound
    assert story.clip_sound(_clip(tmp_path, "rain2.mp4", "anoisesrc=d=3:c=pink:a=0.3"), "off") == "off"  # you turned it off
    assert story.clip_sound(tmp_path / "x.png") == "off"
