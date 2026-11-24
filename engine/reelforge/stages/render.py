"""Stage 8: render (FFmpeg).

Executes the EditPlan deterministically: trim -> layout -> effects -> burn
captions -> encode. No pixels are decided by AI here; this stage only carries
out the plan (SPEC "AI decides what, deterministic rendering decides how").

Layouts:
  crop   crop window follows the reframe keyframes (piecewise-linear x/y
         expressions evaluated per frame by FFmpeg's crop filter)
  fit    whole frame scaled to fit, over a blurred + darkened fill of itself
  audio  audiogram: brand background + live waveform (audio-only sources)

The ASS file is referenced by basename with the FFmpeg process `cwd` set to the
clip directory, which sidesteps libass's Windows path-escaping (drive colons).
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Callable

from ..media import ffmpeg_bin
from ..schemas import CropKeyframe, EditPlan

ProgressFn = Callable[[str], None]

ACCENT = "0xFF2D7A"       # brand magenta: progress bar / waveform colour
BACKGROUND = "0x0B0720"   # brand indigo: audiogram background


def piecewise_expr(points: list[tuple[float, int]]) -> str:
    """FFmpeg expression for a value that moves linearly between (t, v) points
    and holds before the first / after the last."""
    if not points:
        return "0"
    if len(points) == 1 or all(v == points[0][1] for _, v in points):
        return str(points[0][1])
    expr = str(points[-1][1])
    for (t0, v0), (t1, v1) in reversed(list(zip(points, points[1:]))):
        span = max(t1 - t0, 1e-3)
        seg = str(v0) if v0 == v1 else f"{v0}+({v1 - v0})*(t-{t0:.3f})/{span:.3f}"
        expr = f"if(lt(t,{t1:.3f}),{seg},{expr})"
    t_first, v_first = points[0]
    if t_first > 0:
        expr = f"if(lt(t,{t_first:.3f}),{v_first},{expr})"
    return expr


def crop_filter(keys: list[CropKeyframe]) -> str:
    k0 = keys[0]
    x = piecewise_expr([(k.t, k.x) for k in keys])
    y = piecewise_expr([(k.t, k.y) for k in keys])
    return f"crop=w={k0.w}:h={k0.h}:x='{x}':y='{y}'"


def build_filtergraph(
    plan: EditPlan,
    has_audio: bool,
    ass_name: str | None,
) -> tuple[str, bool]:
    """Return (filter_complex, has_audio_out). Video ends at [v], audio at [a]."""
    W, H = plan.out_w, plan.out_h
    dur = max(0.05, plan.duration)
    parts: list[str] = []

    audio_label = None
    if has_audio:
        chain = "[0:a]"
        if plan.layout == "audio":
            parts.append("[0:a]asplit=2[aw][an]")
            chain = "[an]"
        if plan.audio.normalize_lufs is not None:
            parts.append(
                f"{chain}loudnorm=I={plan.audio.normalize_lufs}:TP=-1.5:LRA=11,"
                "aresample=48000[a]"
            )
        else:
            parts.append(f"{chain}aresample=48000[a]")
        audio_label = "[a]"

    if plan.layout == "audio":
        wave_h = H // 5
        parts.append(f"color=c={BACKGROUND}:s={W}x{H}:r=30:d={dur:.3f}[bgc]")
        if has_audio:
            parts.append(
                f"[aw]showwaves=s={W}x{wave_h}:mode=cline:rate=30:colors={ACCENT}@0.9,"
                "format=yuva420p[wave]"
            )
            parts.append(f"[bgc][wave]overlay=0:(H-h)/2:shortest=1[base]")
        else:
            parts.append("[bgc]null[base]")
    elif plan.layout == "fit":
        sw, sh = max(2, (W // 8) // 2 * 2), max(2, (H // 8) // 2 * 2)
        parts.append("[0:v]split=2[bgsrc][fgsrc]")
        parts.append(
            f"[bgsrc]scale={sw}:{sh}:force_original_aspect_ratio=increase,crop={sw}:{sh},"
            f"boxblur=6:2,scale={W}:{H},eq=brightness=-0.08:saturation=1.15[bg]"
        )
        parts.append(f"[fgsrc]scale={W}:{H}:force_original_aspect_ratio=decrease,setsar=1[fg]")
        parts.append("[bg][fg]overlay=(W-w)/2:(H-h)/2[base]")
    else:
        if not plan.crop_keyframes:
            raise RuntimeError("EditPlan has no crop keyframes. Run reframe first.")
        parts.append(
            f"[0:v]{crop_filter(plan.crop_keyframes)},scale={W}:{H}:flags=lanczos,setsar=1[base]"
        )

    current = "[base]"
    if plan.effects.progress_bar:
        bar_h = max(6, H // 160)
        parts.append(f"color=c={ACCENT}:s={W}x{bar_h}:r=30:d={dur:.3f}[bar]")
        parts.append(f"{current}[bar]overlay=x='-w+W*t/{dur:.3f}':y=H-h:eof_action=pass[pb]")
        current = "[pb]"
    if ass_name:
        parts.append(f"{current}ass={ass_name}[v]")
    else:
        parts.append(f"{current}null[v]")
    return ";".join(parts), audio_label is not None


def render_clip(
    plan: EditPlan,
    out_path: Path,
    ass_path: Path | None = None,
    has_audio: bool = True,
    progress: ProgressFn | None = None,
) -> Path:
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    duration = max(0.05, plan.duration)
    graph, audio_out = build_filtergraph(plan, has_audio, ass_path.name if ass_path else None)

    tmp = out_path.with_name(out_path.stem + ".part.mp4")
    cmd = [
        ffmpeg_bin(), "-y", "-v", "error",
        "-ss", f"{plan.in_:.3f}",
        "-i", plan.source_asset,
        "-t", f"{duration:.3f}",
        "-filter_complex", graph,
        "-map", "[v]",
    ]
    if audio_out:
        cmd += ["-map", "[a]", "-c:a", "aac", "-b:a", "160k", "-ar", "48000"]
    cmd += [
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        "-max_muxing_queue_size", "2048",
        tmp.name,
    ]

    log(f"ffmpeg {plan.layout} layout -> {out_path.name}")
    proc = subprocess.run(cmd, cwd=str(out_path.parent), capture_output=True, text=True,
                          encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg render failed: {proc.stderr.strip()[-1200:]}")
    # Atomic publish: a crashed render never leaves a half-written clip_NN.mp4.
    tmp.replace(out_path)
    return out_path
