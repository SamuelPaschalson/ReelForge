"""Stage 8 — render (FFmpeg).

Executes the EditPlan deterministically: trim -> compose face panels -> burn
captions -> encode. The reframe stage produces a panel layout (1-3 face panels);
here we crop+scale each panel and overlay it onto the output canvas via a single
filter_complex, then burn the ASS captions and encode.

The ASS file is referenced by basename with the FFmpeg process `cwd` set to the
clip directory, which sidesteps libass's Windows path-escaping (drive colons).
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Callable

from ..media import ffmpeg_bin
from ..schemas import EditPlan

ProgressFn = Callable[[str], None]


def _build_filter(plan: EditPlan, ass_name: str | None) -> tuple[str, str, str]:
    """Return (filter_complex, video_map_label, audio_map_label)."""
    ow, oh = plan.out_w, plan.out_h

    # Panels (fall back to a single full-frame crop from legacy keyframes).
    panels = plan.panels
    if not panels and plan.crop_keyframes:
        k = plan.crop_keyframes[0]
        from ..schemas import Panel
        panels = [Panel(sx=k.x, sy=k.y, sw=k.w, sh=k.h, dx=0, dy=0, dw=ow, dh=oh)]
    if not panels:
        raise RuntimeError("EditPlan has no panels — run reframe first.")

    fc = [f"color=c=black:s={ow}x{oh}[bg]"]
    for i, p in enumerate(panels):
        fc.append(f"[0:v]crop={p.sw}:{p.sh}:{p.sx}:{p.sy},scale={p.dw}:{p.dh}:flags=bicubic[p{i}]")
    prev = "bg"
    for i, p in enumerate(panels):
        out = f"c{i}"
        fc.append(f"[{prev}][p{i}]overlay={p.dx}:{p.dy}:shortest=1[{out}]")
        prev = out
    if ass_name:
        fc.append(f"[{prev}]ass={ass_name}[vout]")
        vmap = "[vout]"
    else:
        vmap = f"[{prev}]"

    # Audio chain inside the same graph (so we don't mix -af with -filter_complex).
    af = []
    if plan.audio.denoise:
        af.append("afftdn=nr=12")
    if plan.audio.normalize_lufs is not None:
        af.append(f"loudnorm=I={plan.audio.normalize_lufs}:TP=-1.5:LRA=11")
    if af:
        fc.append(f"[0:a]{','.join(af)}[aout]")
        amap = "[aout]"
    else:
        amap = "0:a?"

    return ";".join(fc), vmap, amap


def render_clip(
    plan: EditPlan,
    out_path: Path,
    ass_path: Path | None = None,
    progress: ProgressFn | None = None,
) -> Path:
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    duration = max(0.05, plan.out - plan.in_)

    filter_complex, vmap, amap = _build_filter(plan, ass_path.name if ass_path else None)

    # Smaller files: CRF quality target with a VBV ceiling. CRF keeps simple
    # clips small; the ceiling caps dense scenes near the social-standard size.
    if plan.out_h >= 1920:
        crf, maxrate, bufsize = "22", "3200k", "6400k"
    else:
        crf, maxrate, bufsize = "24", "1500k", "3000k"
    cmd = [
        ffmpeg_bin(), "-y",
        "-ss", f"{plan.in_:.3f}",
        "-i", plan.source_asset,
        "-t", f"{duration:.3f}",
        "-filter_complex", filter_complex,
        "-map", vmap, "-map", amap,
        "-c:v", "libx264", "-preset", "fast", "-crf", crf,
        "-maxrate", maxrate, "-bufsize", bufsize,
        "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", out_path.name,
    ]

    log(f"ffmpeg compose {len(plan.panels) or 1} panel(s) @ {plan.out_w}x{plan.out_h} crf{crf} -> {out_path.name}")
    proc = subprocess.run(cmd, cwd=str(out_path.parent), capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg render failed: {proc.stderr.strip()[-1000:]}")
    return out_path
