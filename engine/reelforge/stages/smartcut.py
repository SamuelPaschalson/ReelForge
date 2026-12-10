"""Smart cuts: tighten pauses inside a clip, without losing moments worth seeing.

Each pause between spoken words is judged on its own:
  * nothing happening (little movement, quiet)          -> cut (jump cut)
  * something to see but slow (some movement or sound)  -> speed it up (ramp)
  * a strong moment (big movement, a scene change, or
    loud non-speech sound such as laughter, applause or
    music)                                              -> keep as is

The clip is rebuilt once as a short intermediate video on the new timeline,
and words, sentences, speech and scene cuts are re-timed to match, so the rest
of the pipeline (captions, face tracking, layouts, punch-ins, sound) runs on it
unchanged and stays in sync.
"""

from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np

MIN_GAP_S = 0.55       # shorter pauses are natural rhythm: left alone
EDGE_PAD_S = 0.12      # keep a breath before and after each word
RAMP_SPEED = 2.0       # "worth seeing but slow" plays at this speed
MAX_SEGMENTS = 80
MOTION_KEEP = 9.0      # mean frame difference (0..255) that counts as a strong moment
MOTION_RAMP = 3.0      # ... and as "something is happening"
AUDIO_KEEP = 0.55      # gap loudness relative to the clip's speech: laughter, music, applause
AUDIO_RAMP = 0.22


def _ffmpeg():
    from ..media import ffmpeg_bin
    return ffmpeg_bin()


def _motion(src: str, a: float, b: float) -> float:
    """Average change between frames in [a, b] (small grey frames at 6 fps)."""
    w, h = 64, 36
    r = subprocess.run([_ffmpeg(), "-v", "error", "-ss", f"{a:.3f}", "-t", f"{max(0.2, b - a):.3f}", "-i", src,
                        "-vf", f"fps=6,scale={w}:{h},format=gray", "-f", "rawvideo", "pipe:1"],
                       capture_output=True, timeout=60)
    frames = np.frombuffer(r.stdout, dtype=np.uint8)
    n = frames.size // (w * h)
    if n < 2:
        return 0.0
    frames = frames[: n * w * h].reshape(n, h, w).astype(np.int16)
    return float(np.abs(np.diff(frames, axis=0)).mean())


def _audio(src: str, a: float, b: float) -> np.ndarray:
    r = subprocess.run([_ffmpeg(), "-v", "error", "-ss", f"{a:.3f}", "-t", f"{max(0.1, b - a):.3f}", "-i", src,
                        "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1"], capture_output=True, timeout=60)
    return np.frombuffer(r.stdout, dtype=np.int16).astype(np.float32)


def _rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(x * x))) if x.size else 0.0


PACE_MIN_GAP_S = 0.4    # Pace Tightener trims shorter pauses too


def plan_timeline(words: list, clip_start: float, clip_end: float, src: str, scene_cuts: list[float],
                  has_audio: bool, log=None, pace: bool = False) -> list[tuple[float, float, float]]:
    """[(src_start, src_end, speed)] covering the clip; cut pauses are left out.
    pace: also cut filler words and stutters (stages/pace.py) and shorter pauses."""
    ws = [w for w in words if w.end > clip_start and w.start < clip_end]
    if len(ws) < 2:
        return [(clip_start, clip_end, 1.0)]
    min_gap = PACE_MIN_GAP_S if pace else MIN_GAP_S
    events: list[tuple[float, float, str]] = []   # (a, b, "cut" | "ramp")
    fillers = stutters = 0
    if pace:
        from .pace import word_cuts
        for a, b, why in word_cuts(ws):
            events.append((max(a, clip_start), min(b, clip_end), "cut"))
            if why == "filler":
                fillers += 1
            else:
                stutters += 1
    gaps = []
    for prev, nxt in zip(ws, ws[1:]):
        a, b = prev.end + EDGE_PAD_S, nxt.start - EDGE_PAD_S
        if b - a >= min_gap - 2 * EDGE_PAD_S and nxt.start - prev.end >= min_gap:
            gaps.append((a, b))

    # the clip's audio is read once and sliced: one FFmpeg seek instead of one per pause
    clip_audio = _audio(src, clip_start, clip_end) if has_audio and gaps else np.zeros(0, np.float32)

    def aud(a: float, b: float) -> np.ndarray:
        i, j = int((a - clip_start) * 8000), int((b - clip_start) * 8000)
        return clip_audio[max(0, i):max(0, j)]

    speech_rms = 1.0
    if has_audio and gaps:
        speech = np.concatenate([aud(w.start, w.end) for w in ws] or [np.zeros(1)])
        speech_rms = max(1.0, _rms(speech))

    kept = ramped = cut = 0
    for a, b in gaps:
        if any(a <= c <= b for c in scene_cuts):
            kept += 1
            continue
        x = aud(a, b) if has_audio else np.zeros(1)
        motion = _motion(src, a, b)
        loud = _rms(x) / speech_rms if has_audio else 0.0
        decision = ("keep" if motion >= MOTION_KEEP or loud >= AUDIO_KEEP
                    else "ramp" if motion >= MOTION_RAMP or loud >= AUDIO_RAMP
                    else "cut")
        if decision == "keep":
            kept += 1
            continue
        events.append((a, b, decision))
        if decision == "ramp":
            ramped += 1
        else:
            cut += 1

    # merge overlapping events (a cut wins over a ramp) and lay out the kept segments
    events.sort()
    merged: list[list] = []
    for a, b, d in events:
        if b - a <= 0.04:
            continue
        if merged and a <= merged[-1][1] + 0.02:
            m = merged[-1]
            m[1] = max(m[1], b)
            if d == "cut":
                m[2] = "cut"
        else:
            merged.append([a, b, d])
    segs, cursor = [], clip_start
    for a, b, d in merged:
        if a > cursor:
            segs.append((cursor, a, 1.0))
        if d == "ramp":
            segs.append((max(a, cursor), b, RAMP_SPEED))
        cursor = max(cursor, b)
    if clip_end > cursor:
        segs.append((cursor, clip_end, 1.0))
    if log:
        msg = f"smart cuts: {cut} pause(s) cut, {ramped} sped up, {kept} kept"
        if pace:
            msg += f"; pace: {fillers} filler(s), {stutters} stutter(s)"
        log(msg)
    if len(segs) > MAX_SEGMENTS or not merged:
        return [(clip_start, clip_end, 1.0)]
    return [s for s in segs if s[1] - s[0] > 0.04]


def remap(t: float, segs: list[tuple[float, float, float]]) -> float | None:
    """Source time -> new timeline time (None if it falls in a cut)."""
    n = 0.0
    for a, b, s in segs:
        if t < a:
            return None
        if t <= b:
            return n + (t - a) / s
        n += (b - a) / s
    return None


def build_condensed(src: str, segs: list[tuple[float, float, float]], out: Path, has_audio: bool) -> None:
    """Render the new timeline as one high-quality intermediate video."""
    parts, labels = [], []
    for i, (a, b, s) in enumerate(segs):
        parts.append(f"[0:v]trim={a:.3f}:{b:.3f},setpts=(PTS-STARTPTS)/{s}[v{i}]")
        lab = f"[v{i}]"
        if has_audio:
            tempo = f",atempo={s}" if s != 1.0 else ""
            parts.append(f"[0:a]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS{tempo}[a{i}]")
            lab += f"[a{i}]"
        labels.append(lab)
    parts.append(f"{''.join(labels)}concat=n={len(segs)}:v=1:a={1 if has_audio else 0}[v]{'[a]' if has_audio else ''}")
    cmd = [_ffmpeg(), "-y", "-v", "error", "-ss", f"{max(0.0, min(a for a, _, _ in segs) - 1):.3f}", "-copyts", "-i", src,
           "-filter_complex", ";".join(parts), "-map", "[v]"]
    if has_audio:
        cmd += ["-map", "[a]", "-c:a", "aac", "-b:a", "256k"]
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "15", "-pix_fmt", "yuv420p", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=1800)
    if r.returncode != 0 or not out.exists():
        raise RuntimeError(f"smart cuts render failed: {r.stderr[-300:]}")


def remap_all(t: float, segs: list[tuple[float, float, float]]) -> list[float]:
    """Source time -> every new-timeline time it appears at (a cold-open line appears twice)."""
    out, n = [], 0.0
    for a, b, s in segs:
        if a <= t <= b:
            out.append(n + (t - a) / s)
        n += (b - a) / s
    return out


def condense(analysis, cand, src_words: list, clips_dir: Path, log=None):
    """Tightened clip + re-timed data, or None when nothing is worth cutting."""
    src = str(analysis.source.path)
    segs = plan_timeline(src_words, cand.start, cand.end, src, list(analysis.scene_cuts or []),
                         bool(analysis.source.has_audio), log)
    if len(segs) <= 1 and segs[0][2] == 1.0:
        return None
    return rebuild(analysis, cand, src_words, segs, clips_dir)


def rebuild(analysis, cand, src_words: list, segs: list[tuple[float, float, float]], clips_dir: Path,
            mark_first_join: bool = False):
    """Render the source segments (in order, any speed, repeats allowed) as one clip and
    re-time everything onto it. Returns (analysis_view, cand_view, words_view), on the new
    timeline starting at 0. mark_first_join: the join after the first segment (a cold open)
    counts as a scene cut, so it gets a transition sound like any cut."""
    from ..media import probe
    from ..schemas import Word

    src = str(analysis.source.path)
    key = hashlib.sha256(json.dumps([src, [[round(x, 3) for x in s] for s in segs]]).encode()).hexdigest()[:16]
    out = Path(clips_dir) / f"{cand.id}.tight.mp4"
    stamp = Path(clips_dir) / f"{cand.id}.tight.key"
    if not (out.exists() and stamp.exists() and stamp.read_text("utf-8").strip() == key):
        build_condensed(src, segs, out, bool(analysis.source.has_audio))
        stamp.write_text(key, "utf-8")

    def pairs(a_src, b_src):
        """Each (start, end) on the new timeline for a source span, one per segment holding it."""
        res, n = [], 0.0
        for a, b, s in segs:
            if a_src >= a - 1e-6 and b_src <= b + 1e-6:
                res.append((n + (a_src - a) / s, n + (b_src - a) / s))
            n += (b - a) / s
        return res

    words = []
    for w in src_words:
        for a, b in pairs(w.start, w.end):
            if b > a:
                words.append(Word(start=round(a, 3), end=round(b, 3), text=w.text))
    words.sort(key=lambda w: w.start)

    def overlaps(a_src, b_src):
        """Like pairs, but a span only partly inside a segment keeps the part that is
        (a sentence the cold open cuts off mid-way still captions its opening)."""
        res, n = [], 0.0
        for a, b, s in segs:
            lo, hi = max(a_src, a), min(b_src, b)
            if hi > lo:
                res.append((n + (lo - a) / s, n + (hi - a) / s, lo, hi))
            n += (b - a) / s
        return res

    def spans(items):
        res = []
        for it in items or []:
            for a, b, lo, hi in overlaps(it.start, it.end):
                if b <= a:
                    continue
                upd = {"start": round(a, 3), "end": round(b, 3)}
                if (lo > it.start + 1e-6 or hi < it.end - 1e-6) and isinstance(getattr(it, "text", None), str):
                    inside = [w.text for w in src_words if w.start >= lo - 1e-6 and w.end <= hi + 1e-6]
                    if not inside:
                        continue
                    upd["text"] = " ".join(inside)
                res.append(it.model_copy(update=upd))
        return sorted(res, key=lambda x: x.start)

    joins = [round((segs[0][1] - segs[0][0]) / segs[0][2], 3)] if mark_first_join and len(segs) > 1 else []
    cuts = sorted({round(x, 3) for c in analysis.scene_cuts or [] for x in remap_all(c, segs)} | set(joins))

    source = probe(out)
    source.source_kind = analysis.source.source_kind
    source.source_url = getattr(analysis.source, "source_url", None)
    source.title = getattr(analysis.source, "title", None)
    view = analysis.model_copy(update={
        "source": source,
        "words": words,
        "sentences": spans(getattr(analysis, "sentences", None)),
        "speech_segments": spans(getattr(analysis, "speech_segments", None)),
        "scene_cuts": cuts,
    })
    dur = float(source.duration or sum((b - a) / s for a, b, s in segs))
    cand_view = cand.model_copy(update={"start": 0.0, "end": dur, "duration": dur})
    return view, cand_view, words
