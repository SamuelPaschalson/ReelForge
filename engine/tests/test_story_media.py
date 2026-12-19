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
