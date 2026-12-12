import json
import subprocess

import pytest

from reelforge import metadata
from reelforge.media import ffmpeg_bin, ffprobe_bin


def _tags(path):
    probe = ffprobe_bin()
    out = subprocess.run([probe, "-v", "error", "-show_entries", "format_tags:stream_tags", "-of", "json", str(path)],
                         capture_output=True, text=True).stdout
    data = json.loads(out or "{}")
    tags = dict((data.get("format") or {}).get("tags") or {})
    for s in data.get("streams") or []:
        tags.update({f"stream.{k}": v for k, v in (s.get("tags") or {}).items()})
    return {k.lower(): v for k, v in tags.items()}


def test_tags_are_one_clean_line():
    t = metadata.tags_for("Big\x00 moment\n", "  My\tChannel ", "Commentary and review of X", 2026)
    assert t == {"title": "Big moment", "artist": "My Channel", "author": "My Channel",
                 "comment": "Commentary and review of X", "description": "Commentary and review of X", "date": "2026"}
    assert metadata.tags_for(None, "", None) == {}


def test_finalize_drops_source_tags_and_writes_ours(tmp_path):
    src = tmp_path / "clip.mp4"
    r = subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=1",
                        "-f", "lavfi", "-i", "sine=d=1", "-shortest", "-c:v", "libx264", "-c:a", "aac",
                        "-metadata", "location=+51.5074-000.1278/", "-metadata", "title=IMG_0042",
                        "-metadata", "make=Phone", str(src)], capture_output=True)
    if r.returncode:
        pytest.skip("ffmpeg can't make a test clip here")
    before = _tags(src)
    assert before.get("title") == "IMG_0042"
    assert metadata.finalize(src, metadata.tags_for("My clip", "My Channel"))
    after = _tags(src)
    assert after.get("title") == "My clip" and after.get("artist") == "My Channel"
    assert not any(k in after for k in ("location", "make", "encoder"))
    assert not any("lavf" in str(v).lower() or "lavc" in str(v).lower() for v in after.values())


def test_finalize_leaves_the_file_alone_when_it_fails(tmp_path):
    bad = tmp_path / "bad.mp4"
    bad.write_bytes(b"not a video")
    assert metadata.finalize(bad, {"title": "x"}) is False
    assert bad.read_bytes() == b"not a video"


def test_cover_from_a_frame_and_from_a_picture(tmp_path):
    clip = tmp_path / "c.mp4"
    r = subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=108x192:d=2", "-c:v", "libx264", str(clip)], capture_output=True)
    if r.returncode:
        pytest.skip("ffmpeg can't make a test clip here")
    out = metadata.make_cover(tmp_path / "cover.jpg", video=clip, at=1.0)
    assert out.read_bytes()[:3] == b"\xff\xd8\xff"
    pic = tmp_path / "pic.png"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=64x64", "-frames:v", "1", str(pic)], check=True)
    assert metadata.make_cover(tmp_path / "c2.jpg", image=pic).stat().st_size > 0
    bad = tmp_path / "bad.png"
    bad.write_bytes(b"nope")
    with pytest.raises(RuntimeError, match="couldn't be read"):
        metadata.make_cover(tmp_path / "c3.jpg", image=bad)
