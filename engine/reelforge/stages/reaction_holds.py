"""Reactions with talking pauses ("Pause clip, keep talking").

While recording a reaction, the user can pause the clip and keep talking. The
recorder notes each pause as a hold: {at: clip second, dur: seconds talked}.
Here the rendered clip is lengthened: at each hold its picture freezes on that
frame and its sound goes quiet for `dur` seconds, then it carries on. The
user's continuous reaction is then laid over it (picture-in-picture or
stacked), so everything stays in sync and the clip grows by the talk time.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

MAX_HOLDS = 50


def clean_holds(raw, clip_dur: float) -> list[tuple[float, float]]:
    out = []
    for h in (raw or [])[:MAX_HOLDS]:
        try:
            at, dur = float(h.get("at")), float(h.get("dur"))
        except (AttributeError, TypeError, ValueError):
            continue
        if 0 <= at <= clip_dur + 0.05 and 0.3 <= dur <= 600:
            out.append((round(min(at, clip_dur), 3), round(dur, 3)))
    return sorted(out)


def compose(main: Path, reaction: Path, holds: list[tuple[float, float]], pos: str, audio: str,
            w: int, h: int, main_has_audio: bool, rx_has_audio: bool, out: Path, duration: float) -> None:
    from ..media import ffmpeg_bin

    parts = []
    # 1) the clip, lengthened: freeze and silence at every hold
    cuts = [0.0] + [a for a, _ in holds] + [duration]
    hold_at = {a: d for a, d in holds}
    v_labels, a_labels = [], []
    for k in range(len(cuts) - 1):
        a, b = cuts[k], cuts[k + 1]
        if b - a < 0.02 and b not in hold_at:
            continue
        d = hold_at.get(b, 0.0) if k < len(cuts) - 2 else hold_at.get(b, 0.0)
        freeze = f",tpad=stop_mode=clone:stop_duration={d:.3f}" if d else ""
        parts.append(f"[0:v]trim=start={a:.3f}:end={max(b, a + 0.04):.3f},setpts=PTS-STARTPTS{freeze}[mv{k}]")
        v_labels.append(f"[mv{k}]")
        if main_has_audio:
            pad = f",apad=pad_dur={d:.3f}" if d else ""
            parts.append(f"[0:a]atrim=start={a:.3f}:end={max(b, a + 0.04):.3f},asetpts=PTS-STARTPTS{pad}[ma{k}]")
            a_labels.append(f"[ma{k}]")
    seg = len(v_labels)
    if main_has_audio:
        parts.append("".join(v + a for v, a in zip(v_labels, a_labels)) + f"concat=n={seg}:v=1:a=1[mv][ma]")
    else:
        parts.append("".join(v_labels) + f"concat=n={seg}:v=1:a=0[mv]")
    total = duration + sum(d for _, d in holds)

    # 2) the reaction over it (continuous; a short recording holds its last frame)
    rx = "[1:v]setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=600"
    if pos in ("top", "bottom"):
        half = (h // 2) // 2 * 2
        parts.append(f"{rx},scale={w}:{half}:force_original_aspect_ratio=increase,crop={w}:{half},setsar=1[rv]")
        parts.append(f"[mv]scale={w}:{half}:force_original_aspect_ratio=increase,crop={w}:{half},setsar=1[mh]")
        order = "[rv][mh]" if pos == "top" else "[mh][rv]"
        parts.append(f"{order}vstack=inputs=2[vout]")
    else:
        pw = int(w * 0.36) // 2 * 2
        m = int(w * 0.04)
        x = m if pos in ("tl", "bl") else f"W-w-{m}"
        y = int(h * 0.06) if pos in ("tl", "tr") else f"H-h-{int(h * 0.16)}"
        parts.append(f"{rx},scale={pw}:-2,pad=iw+8:ih+8:4:4:white[rv]")
        parts.append(f"[mv][rv]overlay={x}:{y}:shortest=0[vout]")

    # 3) sound: the clip plus the user's voice
    amap = []
    if main_has_audio and rx_has_audio and audio != "mute":
        parts.append("[1:a]asetpts=PTS-STARTPTS,apad[rxa]")
        parts.append("[ma][rxa]amix=inputs=2:duration=first:normalize=0[aout]")
        amap = ["-map", "[aout]"]
    elif main_has_audio:
        amap = ["-map", "[ma]"]
    elif rx_has_audio and audio != "mute":
        amap = ["-map", "1:a"]

    cmd = [ffmpeg_bin(), "-y", "-v", "error", "-i", str(main), "-i", str(reaction),
           "-filter_complex", ";".join(parts), "-map", "[vout]", *amap, "-t", f"{total:.3f}",
           "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=3600)
    if r.returncode != 0 or not out.exists():
        raise RuntimeError(f"reaction with pauses failed: {r.stderr[-400:]}")
