"""Reaction emoji that float up over the finished clip, at the moments the user tapped.

Taps are timed on the final timeline (the recording clock), so taps made while the clip
was paused for talking land where they happened. Images: Noto Emoji (Apache-2.0),
engine/reelforge/assets/emoji/<kind>.png.
"""
from __future__ import annotations

import random
import subprocess
from pathlib import Path

from ..media import ffmpeg_bin

EMOJI_DIR = Path(__file__).resolve().parent.parent / "assets" / "emoji"
KINDS = ("lol", "fire", "wow", "dead", "facts", "cap", "love")
FLOAT_S = 1.3
MAX_FLOATS = 60


def clean(raw, duration: float) -> list[tuple[float, str]]:
    out = []
    for it in (raw or [])[:MAX_FLOATS]:
        try:
            t, kind = float(it.get("t")), str(it.get("kind"))
        except (AttributeError, TypeError, ValueError):
            continue
        if kind in KINDS and 0 <= t < duration and (EMOJI_DIR / f"{kind}.png").exists():
            out.append((round(t, 3), kind))
    return sorted(out)


def apply(video: Path, floats: list[tuple[float, str]], out: Path, w: int, h: int,
          duration: float, seed: int = 7) -> Path:
    """Overlay the floating emoji; the audio is copied untouched."""
    rnd = random.Random(seed)
    kinds = sorted({k for _, k in floats})
    size = int(min(w, h) * 0.17) // 2 * 2
    rise = h * 0.32                       # pixels travelled over FLOAT_S
    cmd = [ffmpeg_bin(), "-y", "-v", "error", "-i", str(video)]
    for k in kinds:
        cmd += ["-loop", "1", "-framerate", "30", "-t", f"{duration + 1:.3f}", "-i", str(EMOJI_DIR / f"{k}.png")]
    parts, uses = [], {k: [i for i, (_, kk) in enumerate(floats) if kk == k] for k in kinds}
    for n, k in enumerate(kinds, start=1):
        labels = "".join(f"[e{i}]" for i in uses[k])
        parts.append(f"[{n}:v]format=rgba,scale={size}:{size},split={len(uses[k])}{labels}" if len(uses[k]) > 1
                     else f"[{n}:v]format=rgba,scale={size}:{size}[e{uses[k][0]}]")
    base = "[0:v]"
    for i, (t, _k) in enumerate(floats):
        # left or right edge (like live-stream hearts), clear of centred captions and faces
        x = int(w * (rnd.uniform(0.03, 0.2) if i % 2 == 0 else rnd.uniform(0.66, 0.83)))
        y0 = int(h * rnd.uniform(0.58, 0.72))
        end = t + FLOAT_S
        parts.append(f"[e{i}]fade=t=in:st={t:.3f}:d=0.15:alpha=1,fade=t=out:st={end - 0.45:.3f}:d=0.45:alpha=1[f{i}]")
        nxt = f"[v{i}]"
        parts.append(f"{base}[f{i}]overlay=x={x}:y='{y0}-(t-{t:.3f})*{rise / FLOAT_S:.1f}':"
                     f"enable='between(t,{t:.3f},{end:.3f})':eof_action=pass{nxt}")
        base = nxt
    cmd += ["-filter_complex", ";".join(parts), "-map", base, "-map", "0:a?",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "copy", "-movflags", "+faststart", str(out)]
    subprocess.run(cmd, check=True, capture_output=True)
    return out
