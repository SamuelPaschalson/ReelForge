"""Stage 8: render (FFmpeg).

Executes the EditPlan deterministically: trim -> layout -> effects -> burn
captions -> encode. No pixels are decided by AI here; this stage only carries
out the plan (SPEC "AI decides what, deterministic rendering decides how").

Layouts:
  crop   crop window follows the reframe keyframes (piecewise-linear x/y
         expressions evaluated per frame by FFmpeg's crop filter)
  fit    whole frame scaled to fit, over a blurred + darkened fill of itself
  audio  audiogram: brand background + live waveform (audio-only sources)
  split  speaker panels stacked on one canvas (with a thin divider) during the
         plan's split_ranges; the tracked crop shows everywhere else

Audio: optional denoise (high-pass + FFT denoiser) before loudness
normalisation, then the fade.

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


DIVIDER = "0xFFFFFF@0.85"   # thin line between split panels
DENOISE = "highpass=f=70,afftdn=nr=12:nf=-30:tn=1"


def enable_expr(ranges: list[tuple[float, float]]) -> str:
    return "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b in ranges) or "0"


def _covers(ranges: list[tuple[float, float]], dur: float) -> bool:
    return bool(ranges) and ranges[0][0] <= 0.05 and ranges[-1][1] >= dur - 0.05 and all(
        abs(a[1] - b[0]) < 1e-3 for a, b in zip(ranges, ranges[1:]))


def crop_filter(keys: list[CropKeyframe]) -> str:
    k0 = keys[0]
    x = piecewise_expr([(k.t, k.x) for k in keys])
    y = piecewise_expr([(k.t, k.y) for k in keys])
    return f"crop=w={k0.w}:h={k0.h}:x='{x}':y='{y}'"


FADE_IN_S = 0.2


def _even2(n: float) -> int:
    return max(2, int(round(n)) // 2 * 2)


LOOP_S = 0.4        # Loop Ender: the last moment blends into the first frame
LOOP_AUDIO_S = 0.12


def loop_s(duration: float) -> float:
    return round(max(0.15, min(LOOP_S, duration / 8)), 3)


def fade_out_s(duration: float) -> float:
    """Ending fade length: ~0.7s, never more than a fifth of the clip."""
    return round(max(0.2, min(0.7, duration / 5)), 3)


def build_filtergraph(
    plan: EditPlan,
    has_audio: bool,
    ass_name: str | None,
    wm_input: int | None = None,
    inputs: dict | None = None,
    np_ass_name: str | None = None,
) -> tuple[str, bool]:
    """Return (filter_complex, has_audio_out). Video ends at [v], audio at [a].

    inputs: extra FFmpeg input indices: {"sfx": {kind: i}, "stickers": [i...],
    "outro": i}. np_ass_name: the now-playing text layer (drawn under captions).
    """
    from .sfx import LEVELS, MANUAL_LEVEL, filter_parts, zoom_filter, zoom_moments

    W, H = plan.out_w, plan.out_h
    dur = max(0.05, plan.duration)
    parts: list[str] = []
    inputs = inputs or {}
    ov = plan.effects.overlays
    npc = ov.now_playing if ov else None

    audio_label = None
    if has_audio:
        chain = "[0:a]"
        if npc:  # the card's bars listen to the clip's own sound
            parts.append("[0:a]asplit=2[a0][anp]")
            chain = "[a0]"
        if plan.layout == "audio":
            parts.append(f"{chain}asplit=2[aw][an]")
            chain = "[an]"
        if plan.audio.denoise:
            chain = f"{chain}{DENOISE},"
        afade = ""
        looping = plan.effects.loop and not (plan.effects.overlays and plan.effects.overlays.outro)
        if looping:   # short fades only: the end meets the start without a click or a dip
            afade = (f",afade=t=in:st=0:d={LOOP_AUDIO_S},"
                     f"afade=t=out:st={max(0.0, dur - LOOP_AUDIO_S):.3f}:d={LOOP_AUDIO_S}")
        elif plan.effects.fade_out:
            fo = fade_out_s(dur)
            afade = f",afade=t=in:st=0:d={FADE_IN_S},afade=t=out:st={max(0.0, dur - fo):.3f}:d={fo}"
        body = (f"loudnorm=I={plan.audio.normalize_lufs}:TP=-1.5:LRA=11,aresample=48000"
                if plan.audio.normalize_lufs is not None else "aresample=48000")
        fx_events = plan.effects.sfx_events  # automatic or hand-placed (filled by the pipeline)
        if fx_events:
            parts.append(f"{chain}{body},aformat=sample_rates=48000:channel_layouts=stereo[am]")
            sfx_parts, labels = filter_parts(fx_events, LEVELS.get(plan.effects.sfx, MANUAL_LEVEL),
                                             inputs.get("sfx"))
            parts.extend(sfx_parts)
            parts.append(f"[am]{''.join(labels)}amix=inputs={len(labels) + 1}:duration=first:normalize=0"
                         f"{afade}[a]")
        else:
            parts.append(f"{chain}{body},aformat=sample_rates=48000:channel_layouts=stereo{afade}[a]")
        audio_label = "[a]"
        rx = plan.effects.reaction
        ridx = inputs.get("reaction")
        if rx and ridx is not None and rx.get("audio") == "mix" and rx.get("has_audio"):
            parts[-1] = parts[-1][:-3] + "[apre]"
            parts.append(f"[{ridx}:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo[rxa]")
            parts.append("[apre][rxa]amix=inputs=2:duration=first:normalize=0[a]")
        mu = plan.effects.music
        midx = inputs.get("music")
        if mu and midx is not None:   # music under the voice: looped, faded, ducked when someone speaks
            parts[-1] = parts[-1][:-3] + "[avo]"
            fo = min(2.0, dur / 4)
            parts.append("[avo]asplit=2[avo1][avsc]")
            parts.append(f"[{midx}:a]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,"
                         f"volume={float(mu.get('db', -20)):.1f}dB,afade=t=in:st=0:d={min(1.0, dur / 4):.2f},"
                         f"afade=t=out:st={max(0.0, dur - fo):.3f}:d={fo:.2f}[mus]")
            parts.append("[mus][avsc]sidechaincompress=threshold=0.02:ratio=4:attack=30:release=500[mduck]")
            parts.append("[avo1][mduck]amix=inputs=2:duration=first:normalize=0[a]")

    if plan.layout == "audio":
        wave_h = H // 5
        parts.append(f"color=c={BACKGROUND}:s={W}x{H}:r=30:d={dur:.3f}[bgc]")
        if has_audio:
            parts.append(
                f"[aw]showwaves=s={W}x{wave_h}:mode=cline:rate=30:colors={plan.effects.progress_color}@0.9,"
                "format=yuva420p[wave]"
            )
            parts.append(f"[bgc][wave]overlay=0:(H-h)/2:shortest=1[base]")
        else:
            parts.append("[bgc]null[base]")
    elif plan.layout == "fit" and plan.aspect == "original":
        # Original shape: just scale the whole frame (nothing to fill).
        parts.append(f"[0:v]scale={W}:{H}:flags=lanczos,setsar=1[base]")
    elif plan.layout == "fit":
        sw, sh = max(2, (W // 8) // 2 * 2), max(2, (H // 8) // 2 * 2)
        parts.append("[0:v]split=2[bgsrc][fgsrc]")
        parts.append(
            f"[bgsrc]scale={sw}:{sh}:force_original_aspect_ratio=increase,crop={sw}:{sh},"
            f"boxblur=6:2,scale={W}:{H},eq=brightness=-0.08:saturation=1.15[bg]"
        )
        parts.append(f"[fgsrc]scale={W}:{H}:force_original_aspect_ratio=decrease,setsar=1[fg]")
        parts.append("[bg][fg]overlay=(W-w)/2:(H-h)/2[base]")
    elif plan.layout == "split" and plan.panels:
        full = _covers(plan.split_ranges, dur)
        need_crop = not full and bool(plan.crop_keyframes)
        n = len(plan.panels) + (1 if need_crop else 0)
        labels = [f"[sv{i}]" for i in range(n)]
        parts.append(f"[0:v]split={n}{''.join(labels)}" if n > 1 else f"[0:v]null{labels[0]}")
        parts.append(f"color=c=black:s={W}x{H}:r=30:d={dur:.3f}[cv0]")
        canvas = "[cv0]"
        for i, p in enumerate(plan.panels):
            parts.append(f"{labels[i]}crop={p.sw}:{p.sh}:{p.sx}:{p.sy},scale={p.dw}:{p.dh}:flags=lanczos,unsharp=5:5:0.55:5:5:0,setsar=1[pn{i}]")
            parts.append(f"{canvas}[pn{i}]overlay={p.dx}:{p.dy}:shortest=1[cv{i + 1}]")
            canvas = f"[cv{i + 1}]"
        # Thin divider lines where panels meet.
        line = max(2, H // 400) // 2 * 2
        seams_y = sorted({p.dy for p in plan.panels if p.dy > 0})
        seams_x = sorted({(p.dx, p.dy, p.dh) for p in plan.panels if p.dx > 0})
        boxes = [f"drawbox=x=0:y={y - line // 2}:w={W}:h={line}:color={DIVIDER}:t=fill" for y in seams_y]
        boxes += [f"drawbox=x={x - line // 2}:y={y}:w={line}:h={h}:color={DIVIDER}:t=fill" for x, y, h in seams_x]
        split_label = "[splitv]"
        parts.append(f"{canvas}{','.join(boxes) if boxes else 'null'}{split_label}")
        if need_crop:
            parts.append(
                f"{labels[-1]}{crop_filter(plan.crop_keyframes)},scale={W}:{H}:flags=lanczos,unsharp=5:5:0.55:5:5:0,setsar=1[trk]"
            )
            parts.append(f"[trk]{split_label}overlay=0:0:enable='{enable_expr(plan.split_ranges)}'[base]")
        else:
            parts.append(f"{split_label}null[base]")
    elif plan.layout == "smart" and plan.segments and plan.crop_keyframes:
        # The tracked crop everywhere; each segment's panel canvas on top during its range.
        segs = plan.segments
        n = 1 + sum(len(sg.panels) for sg in segs)
        labels = [f"[sm{i}]" for i in range(n)]
        parts.append(f"[0:v]split={n}{''.join(labels)}")
        parts.append(f"{labels[0]}{crop_filter(plan.crop_keyframes)},scale={W}:{H}:flags=lanczos,unsharp=5:5:0.55:5:5:0,setsar=1[smb]")
        cur, k = "[smb]", 1
        bg = BACKGROUND if plan.border == "gap" else "black"
        line = max(2, H // 400) // 2 * 2
        # Each segment is built only for its own seconds (trimmed, then shifted back into
        # place), so a long part with many split-screen moments doesn't re-process the
        # whole video once per moment.
        for si, sg in enumerate(segs):
            s0, s1 = max(0.0, sg.start), min(dur, sg.end)
            seg_d = max(0.04, s1 - s0)
            parts.append(f"color=c={bg}:s={W}x{H}:r=30:d={seg_d:.3f}[sc{si}x0]")
            canvas = f"[sc{si}x0]"
            for pi, p in enumerate(sg.panels):
                parts.append(f"{labels[k]}trim=start={s0:.3f}:end={s1:.3f},setpts=PTS-STARTPTS,"
                             f"crop={p.sw}:{p.sh}:{p.sx}:{p.sy},scale={p.dw}:{p.dh}:flags=lanczos,unsharp=5:5:0.55:5:5:0,setsar=1[sp{si}x{pi}]")
                k += 1
                parts.append(f"{canvas}[sp{si}x{pi}]overlay={p.dx}:{p.dy}:shortest=1[sc{si}x{pi + 1}]")
                canvas = f"[sc{si}x{pi + 1}]"
            if plan.border == "line":
                seams = sorted({p.dy for p in sg.panels if p.dy > 0})
                if seams:
                    boxes = ",".join(f"drawbox=x=0:y={y - line // 2}:w={W}:h={line}:color={DIVIDER}:t=fill" for y in seams)
                    parts.append(f"{canvas}{boxes}[sl{si}]")
                    canvas = f"[sl{si}]"
            parts.append(f"{canvas}setpts=PTS+{s0:.3f}/TB[sd{si}]")
            parts.append(f"{cur}[sd{si}]overlay=0:0:eof_action=pass:enable='between(t,{s0:.3f},{s1:.3f})'[smo{si}]")
            cur = f"[smo{si}]"
        parts.append(f"{cur}null[base]")
    else:
        if not plan.crop_keyframes:
            raise RuntimeError("EditPlan has no crop keyframes. Run reframe first.")
        parts.append(
            f"[0:v]{crop_filter(plan.crop_keyframes)},scale={W}:{H}:flags=lanczos,unsharp=5:5:0.55:5:5:0,setsar=1[base]"
        )

    current = "[base]"
    if plan.effects.mirror:  # flip the picture only: watermark, overlays and captions come after
        parts.append(f"{current}hflip[mir]")
        current = "[mir]"
    from .maxedit import grade_filter, punch_filter
    if plan.effects.punches:  # Max edit: hard punch-ins per spoken line
        parts.append(f"{current}{punch_filter(plan.effects.punches, W, H)}[pun]")
        current = "[pun]"
    if plan.effects.grade and grade_filter(plan.effects.grade):  # colour look
        parts.append(f"{current}{grade_filter(plan.effects.grade)}[grd]")
        current = "[grd]"
    zooms = zoom_moments(plan.effects.sfx_events) if plan.layout in ("crop", "fit") else []
    if zooms:  # "intensify": a quick punch-in on the picture
        parts.append(f"{current}{zoom_filter(zooms, W, H)}[zb]")
        current = "[zb]"
    # B-roll: stock cutaways over the picture; the sound, captions and overlays carry on above.
    for k, (bidx, b) in enumerate(zip(inputs.get("broll") or [], plan.effects.broll)):
        t0, d = float(b["t"]), float(b["d"])
        parts.append(f"[{bidx}:v]trim=duration={d:.3f},setpts=PTS-STARTPTS+{t0:.3f}/TB,"
                     f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,format=yuv420p[brv{k}]")
        parts.append(f"{current}[brv{k}]overlay=0:0:eof_action=pass:enable='between(t,{t0:.3f},{t0 + d:.3f})'[bro{k}]")
        current = f"[bro{k}]"
    rx = plan.effects.reaction
    ridx = inputs.get("reaction")
    if rx and ridx is not None:
        hold = "tpad=stop_mode=clone:stop_duration=3600"   # a shorter reaction holds its last frame
        pos = rx.get("pos", "tr")
        if pos in ("top", "bottom"):
            half = _even2(H / 2)
            parts.append(f"[{ridx}:v]{hold},scale={W}:{half}:force_original_aspect_ratio=increase,crop={W}:{half},setsar=1[rxv]")
            parts.append(f"{current}crop={W}:{H - half}:0:{_even2(H * 0.10)},setsar=1[rxm]")
            order = "[rxv][rxm]" if pos == "top" else "[rxm][rxv]"
            parts.append(f"{order}vstack=inputs=2:shortest=1[rxo]")
        else:
            pw = _even2(W * 0.32)
            ph = _even2(pw * 4 / 3)
            m = _even2(W * 0.04)
            x = str(m) if pos in ("tl", "bl") else f"W-w-{m}"
            y = str(_even2(H * 0.06)) if pos in ("tl", "tr") else f"H-h-{_even2(H * 0.22)}"
            parts.append(f"[{ridx}:v]{hold},scale={pw}:{ph}:force_original_aspect_ratio=increase,crop={pw}:{ph},"
                         f"pad={pw + 8}:{ph + 8}:4:4:color=white,setsar=1[rxv]")
            parts.append(f"{current}[rxv]overlay=x={x}:y={y}:shortest=1[rxo]")
        current = "[rxo]"
    if plan.effects.progress_bar:
        bar_h = max(6, H // 160)
        parts.append(f"color=c={plan.effects.progress_color}:s={W}x{bar_h}:r=30:d={dur:.3f}[bar]")
        parts.append(f"{current}[bar]overlay=x='-w+W*t/{dur:.3f}':y=H-h:eof_action=pass[pb]")
        current = "[pb]"
    fx = plan.effects
    if wm_input is not None and fx.watermark_image:
        from .watermark import corner_plan, margins, piecewise
        from .watermark import enable_expr as wm_enable

        portrait = H > W
        mw, mh = round((0.26 if portrait else 0.14) * W), round((0.06 if portrait else 0.09) * H)
        side, top, bottom = margins(W, H)
        start = min(fx.hook_title_s, dur) if (fx.hook_title and fx.watermark_position == "smart") else 0.0
        segs = corner_plan(fx.watermark_position, fx.watermark_motion, fx.watermark_every, dur, 2, start)
        if segs:
            op = max(0.1, min(1.0, fx.watermark_opacity))
            xe = piecewise(segs, lambda c: side if c in ("tl", "bl") else f"W-w-{side}")
            ye = piecewise(segs, lambda c: top if c in ("tl", "tr") else f"H-h-{bottom}")
            parts.append(f"[{wm_input}:v]scale=w={mw}:h={mh}:force_original_aspect_ratio=decrease,"
                         f"format=rgba,colorchannelmixer=aa={op:.2f}[wm]")
            parts.append(f"{current}[wm]overlay=x='{xe}':y='{ye}':enable='{wm_enable(segs)}':eof_action=repeat[wmo]")
            current = "[wmo]"
    # Brand kit overlays: now-playing card, then stickers (all under captions).
    if npc:
        from .overlay import bars_parts, progress_line_parts

        if has_audio:
            bp, blabel, (bx, by) = bars_parts("[anp]", npc, W, H, dur)
            parts.extend(bp)
            parts.append(f"{current}{blabel}overlay={bx}:{by}:shortest=1[npv]")
            current = "[npv]"
        lp, current = progress_line_parts(current, npc, W, H, dur)
        parts.extend(lp)
    if ov and ov.stickers:
        from .overlay import sticker_enable, sticker_xy

        for i, (st, idx) in enumerate(zip(ov.stickers, inputs.get("stickers") or [])):
            sw = max(16, int(W * max(0.08, min(0.6, st.size))) // 2 * 2)
            x, y = sticker_xy(st.position, W)
            en = sticker_enable(st.show, dur)
            when = f":enable='{en}'" if en else ""
            parts.append(f"[{idx}:v]scale={sw}:-2,format=rgba[stk{i}]")
            parts.append(f"{current}[stk{i}]overlay=x={x}:y={y}:shortest=1{when}[stv{i}]")
            current = f"[stv{i}]"

    # Fade AFTER captions so text fades with the picture (no floating captions).
    layers = [f"ass={np_ass_name}"] if np_ass_name else []
    if ass_name:
        layers.append(f"ass={ass_name}")
    tail = ",".join(layers) or "null"
    outro_idx = inputs.get("outro")
    if plan.effects.loop and not (ov and ov.outro and outro_idx is not None):
        # Loop Ender: the finished first frame (captions included) fades in over the last
        # moment, so when the platform replays the clip there is no visible jump.
        L = loop_s(dur)
        parts.append(f"{current}{tail},split=2[lpm][lpf]")
        parts.append(f"[lpf]trim=end_frame=1,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration={L + 0.1:.3f},"
                     f"format=yuva420p,fade=t=in:st=0:d={L}:alpha=1,setpts=PTS+{max(0.0, dur - L):.3f}/TB[lpe]")
        current, tail = "[lpo]", "null"
        parts.append(f"[lpm][lpe]overlay=eof_action=pass:enable='gte(t,{max(0.0, dur - L):.3f})'[lpo]")
    elif plan.effects.fade_out:
        fo = fade_out_s(dur)
        tail += f",fade=t=in:st=0:d={FADE_IN_S},fade=t=out:st={max(0.0, dur - fo):.3f}:d={fo}"

    if ov and ov.outro and outro_idx is not None:
        from .overlay import outro_parts

        parts.append(f"{current}{tail},fps=30,format=yuv420p,setsar=1[vm]")
        parts.extend(outro_parts(ov.outro, outro_idx, W, H))
        if audio_label:  # the main audio becomes [am0]; the joined result is [a]
            parts = [x[:-3] + "[am0]" if x.endswith("[a]") else x for x in parts]
            parts.append("[vm][am0][ov][oa]concat=n=2:v=1:a=1[v][a]")
        else:
            parts.append("[vm][ov]concat=n=2:v=1:a=0[v]")
    else:
        parts.append(f"{current}{tail}[v]")
    return ";".join(parts), audio_label is not None


def render_clip(
    plan: EditPlan,
    out_path: Path,
    ass_path: Path | None = None,
    has_audio: bool = True,
    progress: ProgressFn | None = None,
    np_ass_path: Path | None = None,
) -> Path:
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    duration = max(0.05, plan.duration)
    from .overlay import input_args
    from .sfx import bank_path, needed_kinds

    wm = plan.effects.watermark_image if plan.effects.watermark_image and Path(plan.effects.watermark_image).exists() else None
    extra: list[str] = ["-i", str(Path(wm).resolve())] if wm else []
    nxt = 2 if wm else 1
    inputs: dict = {"sfx": {}, "stickers": []}
    for kind in needed_kinds(plan.effects.sfx_events) if has_audio else []:
        extra += ["-i", str(bank_path(kind))]
        inputs["sfx"][kind] = nxt
        nxt += 1
    ov = plan.effects.overlays
    if ov:
        ov.stickers = [st for st in ov.stickers if Path(st.path).exists()]
        for st in ov.stickers:
            extra += input_args(str(Path(st.path).resolve()))
            inputs["stickers"].append(nxt)
            nxt += 1
        if ov.outro and Path(ov.outro.path).exists():
            extra += input_args(str(Path(ov.outro.path).resolve()))
            inputs["outro"] = nxt
            nxt += 1
    plan.effects.broll = [b for b in plan.effects.broll if Path(b.get("path", "")).exists()]
    inputs["broll"] = []
    for b in plan.effects.broll:
        extra += ["-i", str(Path(b["path"]).resolve())]
        inputs["broll"].append(nxt)
        nxt += 1
    rx = plan.effects.reaction
    if rx and Path(rx.get("path", "")).exists():
        extra += ["-t", f"{duration:.3f}", "-i", str(Path(rx["path"]).resolve())]
        inputs["reaction"] = nxt
        nxt += 1
    mu = plan.effects.music
    if has_audio and mu and Path(mu.get("path", "")).exists():
        extra += ["-stream_loop", "-1", "-t", f"{duration:.3f}", "-i", str(Path(mu["path"]).resolve())]
        inputs["music"] = nxt
        nxt += 1
    graph, audio_out = build_filtergraph(plan, has_audio, ass_path.name if ass_path else None, 1 if wm else None,
                                         inputs, np_ass_path.name if np_ass_path else None)

    import os as _os
    tmp = out_path.with_name(f"{out_path.stem}.{_os.getpid()}.part.mp4")  # one writer per file, even if an old render lingers
    cmd = [
        ffmpeg_bin(), "-y", "-v", "error",
        # the clip is cut at the input, so looping stickers can't stretch it
        "-ss", f"{plan.in_:.3f}", "-t", f"{duration:.3f}",
        "-i", plan.source_asset,
        *extra,
        "-filter_complex", graph,
        "-map", "[v]",
    ]
    if plan.strip_metadata:
        # No device / location / date / tag metadata from the source in the export.
        cmd += ["-map_metadata", "-1", "-map_chapters", "-1", "-fflags", "+bitexact"]
    if audio_out:
        cmd += ["-map", "[a]", "-c:a", "aac", "-b:a", "128k", "-ar", "48000"]
    # Smaller files: CRF quality target + a VBV ceiling (caps dense scenes near
    # the social-standard size), with a compression-friendlier preset.
    if plan.out_h >= 1920:
        crf, maxrate, bufsize = "22", "3200k", "6400k"
    else:
        crf, maxrate, bufsize = "24", "1500k", "3000k"
    cmd += [
        # long videos (recaps, story videos, long parts) encode about twice as fast on veryfast;
        # files come out a little larger, short clips keep the tighter "fast"
        "-c:v", "libx264", "-preset", "veryfast" if duration > 180 else "fast", "-crf", crf,
        "-maxrate", maxrate, "-bufsize", bufsize,
        "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        "-max_muxing_queue_size", "2048",
        tmp.name,
    ]

    log(f"ffmpeg {plan.layout} layout -> {out_path.name}")
    # -progress: a long render (a 10-minute recap) reports how far along it is
    cmd[1:1] = ["-progress", "pipe:1", "-nostats"]
    import tempfile
    with tempfile.TemporaryFile(mode="w+", encoding="utf-8", errors="replace") as err:
        proc = subprocess.Popen(cmd, cwd=str(out_path.parent), stdout=subprocess.PIPE, stderr=err,
                                text=True, encoding="utf-8", errors="replace")
        shown = -1
        for line in proc.stdout:
            if line.startswith("out_time_us=") and duration > 20:
                try:
                    pct = int(min(99, max(0, int(line.split("=", 1)[1]) / 1e6 / duration * 100)))
                except ValueError:
                    continue
                if pct >= shown + 5:
                    shown = pct
                    log(f"rendering {pct}%")
        proc.wait()
        err.seek(0)
        stderr = err.read()
    if proc.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg render failed: {stderr.strip()[-1200:]}")
    # Atomic publish: a crashed render never leaves a half-written clip_NN.mp4.
    tmp.replace(out_path)
    return out_path
