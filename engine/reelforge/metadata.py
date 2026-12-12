"""Final metadata pass on every finished video.

Drops whatever the source or our own post-processing left in the file (device, location,
dates, encoder tags, chapters) and writes clean, honest tags instead: the clip's title,
the creator's name, and for recaps a credit to the work being reviewed. Stream copy only,
so it takes a moment and never touches picture or sound.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

from .media import ffmpeg_bin

MAX_TAG = 200


def clean_tag(v) -> str:
    """One line of printable text, no control characters, capped."""
    s = re.sub(r"[\x00-\x1f\x7f]+", " ", str(v or ""))
    return re.sub(r"\s+", " ", s).strip()[:MAX_TAG]


def tags_for(title=None, creator=None, credit=None, year=None) -> dict:
    tags = {}
    if clean_tag(title):
        tags["title"] = clean_tag(title)
    if clean_tag(creator):
        tags["artist"] = tags["author"] = clean_tag(creator)
    if clean_tag(credit):
        tags["comment"] = tags["description"] = clean_tag(credit)
    if year:
        tags["date"] = str(int(year))
    return tags


def finalize(path: Path, tags: dict, strip: bool = True) -> bool:
    """Rewrite the file's container metadata in place. Returns False (file untouched) on failure."""
    path = Path(path)
    if not path.exists() or (not strip and not tags):
        return False
    tmp = path.with_name(f"{path.stem}.meta.part{path.suffix}")
    cmd = [ffmpeg_bin(), "-y", "-v", "error", "-i", str(path), "-map", "0", "-c", "copy"]
    if strip:
        cmd += ["-map_metadata", "-1", "-map_chapters", "-1", "-fflags", "+bitexact",
                "-flags:v", "+bitexact", "-flags:a", "+bitexact"]
    for k, v in tags.items():
        cmd += ["-metadata", f"{k}={v}"]
    cmd += ["-movflags", "+faststart", str(tmp)]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
        tmp.unlink(missing_ok=True)
        return False
    tmp.replace(path)
    return True


def make_cover(out: Path, video: Path | None = None, at: float = 0.0, image: Path | None = None) -> Path:
    """A cover image for posting: one frame of the clip, or the user's own picture.
    Always a JPG, at most 1920 px on its long side and under 2 MB (YouTube's limit)."""
    out = Path(out)
    src = Path(image) if image else Path(video) if video else None
    if not src or not src.exists():
        raise RuntimeError("Nothing to make the cover from.")
    scale = "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'"
    tmp = out.with_name(f"{out.stem}.part.jpg")
    for q in (3, 6, 10, 16):
        cmd = [ffmpeg_bin(), "-y", "-v", "error"]
        if not image:
            cmd += ["-ss", f"{max(0.0, float(at)):.3f}"]
        cmd += ["-i", str(src), "-frames:v", "1", "-vf", scale, "-q:v", str(q), "-map_metadata", "-1", str(tmp)]
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if proc.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
            tmp.unlink(missing_ok=True)
            raise RuntimeError("That picture couldn't be read. Use a PNG, JPG or WebP." if image else "Couldn't take a frame from the clip.")
        if tmp.stat().st_size <= 2_000_000:
            tmp.replace(out)
            return out
    tmp.unlink(missing_ok=True)
    raise RuntimeError("That picture is too detailed to fit YouTube's 2 MB limit. Try a smaller one.")
