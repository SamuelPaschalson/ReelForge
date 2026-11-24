"""Stage 8 — render (FFmpeg).

Executes the EditPlan deterministically: trim -> crop -> scale -> burn captions
-> encode. No pixels are decided by AI here; this stage only carries out the
plan (SPEC "AI decides what, deterministic rendering decides how").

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

    if not plan.crop_keyframes:
        raise RuntimeError("EditPlan has no crop keyframes — run reframe first.")
    k = plan.crop_keyframes[0]

    vf = f"crop={k.w}:{k.h}:{k.x}:{k.y},scale={plan.out_w}:{plan.out_h}"
    if ass_path is not None:
        vf += f",ass={ass_path.name}"

    cmd = [
        ffmpeg_bin(), "-y",
        "-ss", f"{plan.in_:.3f}",
        "-i", plan.source_asset,
        "-t", f"{duration:.3f}",
        "-vf", vf,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-pix_fmt", "yuv420p",
    ]
    if plan.audio.normalize_lufs is not None:
        cmd += ["-af", f"loudnorm=I={plan.audio.normalize_lufs}:TP=-1.5:LRA=11"]
    cmd += ["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out_path.name]

    log(f"ffmpeg crop+scale+caption -> {out_path.name}")
    proc = subprocess.run(cmd, cwd=str(out_path.parent), capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg render failed: {proc.stderr.strip()[-1000:]}")
    return out_path
