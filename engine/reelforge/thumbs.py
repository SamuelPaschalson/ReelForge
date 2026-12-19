"""Thumbnail maker: three ready thumbnails for a clip, no AI.

Frames come from moments with nothing written on screen: the recap's copy without
captions, the clip between its captions, or (when the clip is captioned throughout)
the original video cropped the way the clip frames it. Each candidate is scored for
sharpness, a clear face and sensible brightness; the three best, a few seconds apart,
get the thumbnail text in big letters, placed away from the face.
"""
from __future__ import annotations

import json
import math
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

from .media import ffmpeg_bin

MAX_SAMPLES = 36
MIN_GAP_S = 2.5          # chosen frames at least this far apart
_ASS_TIME = re.compile(r"^Dialogue:\s*\d+,(\d+):(\d+):(\d+(?:\.\d+)?),(\d+):(\d+):(\d+(?:\.\d+)?),")


@dataclass
class Pick:
    t: float              # seconds in the frame source
    score: float
    face_cy: float | None  # 0 top .. 1 bottom, the biggest face's centre
    clip_t: float          # seconds into the clip (for the cover's "frame at")


def busy_spans(ass_path: Path | None) -> list[tuple[float, float]]:
    """Times when the clip shows captions or its title card (from its .ass file)."""
    spans = []
    if not ass_path or not Path(ass_path).exists():
        return spans
    for line in Path(ass_path).read_text(encoding="utf-8", errors="replace").splitlines():
        m = _ASS_TIME.match(line)
        if m:
            h1, m1, s1, h2, m2, s2 = m.groups()
            spans.append((int(h1) * 3600 + int(m1) * 60 + float(s1), int(h2) * 3600 + int(m2) * 60 + float(s2)))
    return spans


def free_times(duration: float, busy: list[tuple[float, float]], n: int = MAX_SAMPLES, pad: float = 0.12) -> list[float]:
    """Evenly spread sample times that fall outside every busy span."""
    if duration <= 0.6:
        return []
    step = max(0.25, (duration - 0.6) / n)
    out, t = [], 0.3
    while t < duration - 0.3 and len(out) < n * 3:
        if not any(a - pad <= t <= b + pad for a, b in busy):
            out.append(round(t, 3))
        t += step
    if len(out) > n:
        k = len(out) / n
        out = [out[int(i * k)] for i in range(n)]
    return out


def text_boxes(cv2, gray) -> list[tuple[float, float]]:
    """Bands that look like burned-in captions (wide, short, dense high-contrast strokes),
    as (top, height) fractions of the frame. Cheap; no model."""
    import numpy as np
    h, w = gray.shape[:2]
    grad = cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    _, bw = cv2.threshold(grad, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)
    bw = cv2.morphologyEx(bw, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (max(3, w // 30), 1)))
    n, _, stats, _ = cv2.connectedComponentsWithStats(bw, 8)
    out = []
    for i in range(1, n):
        x, y, bw_, bh, a = stats[i]
        if bw_ > w * 0.25 and 0.025 * h < bh < 0.12 * h and bw_ / max(1, bh) > 4 and a > 0.35 * bw_ * bh:
            out.append((y / h, bh / h))
    return out


def text_bands(cv2, gray) -> float:
    """How much of the frame looks like burned-in captions. 0 = none .. 1 = a lot."""
    return min(1.0, sum(hh * 0.6 for _, hh in text_boxes(cv2, gray)) / 0.12)


def cover_band(cv2, frame) -> tuple[float, float] | None:
    """One band (top, bottom as fractions) covering the burned-in captions, padded, or None."""
    gray = cv2.cvtColor(cv2.resize(frame, (max(1, int(frame.shape[1] * 360 / frame.shape[0])), 360)), cv2.COLOR_BGR2GRAY)
    boxes = text_boxes(cv2, gray)
    if not boxes:
        return None
    top = min(y for y, _ in boxes) - 0.02
    bottom = max(y + hh for y, hh in boxes) + 0.02
    if bottom - top > 0.4:   # text all over: covering it would hide the picture
        return None
    return max(0.0, top), min(1.0, bottom)


def score_frame(cv2, frame, detector=None) -> tuple[float, float | None]:
    """Sharp, well lit, with a clear face scores high. Returns (score, face centre y 0..1)."""
    import numpy as np
    h, w = frame.shape[:2]
    small = cv2.resize(frame, (max(1, int(w * 360 / h)), 360)) if h > 360 else frame
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    sharp = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    bright = float(np.mean(gray))
    light = 1.0 if 55 <= bright <= 200 else 0.55 if 30 <= bright <= 230 else 0.2
    face_cy, face_bonus = None, 1.0
    if detector is not None:
        from .stages.reframe import detect_faces
        kind, det = detector
        faces = detect_faces(cv2, kind, det, small, 1.0) if kind else []
        if faces:
            f = faces[0]
            frac = (f.w * f.h) / float(small.shape[0] * small.shape[1])
            face_cy = f.cy / small.shape[0]
            face_bonus = 1.0 + 2.5 * min(frac, 0.12) / 0.12
    words_on_screen = 1.0 - 0.75 * text_bands(cv2, gray)
    return math.log1p(sharp) * light * face_bonus * words_on_screen, face_cy


def choose(cands: list[Pick], k: int = 3, gap: float = MIN_GAP_S) -> list[Pick]:
    """The k best candidates, at least `gap` seconds apart (closer ones only if needed)."""
    ranked = sorted(cands, key=lambda p: p.score, reverse=True)
    out: list[Pick] = []
    for g in (gap, gap / 3, 0.0):
        for p in ranked:
            if len(out) >= k:
                break
            if p not in out and all(abs(p.t - q.t) >= g for q in out):
                out.append(p)
        if len(out) >= k:
            break
    return out


def _crop_at(keys: list[dict], t: float) -> dict | None:
    if not keys:
        return None
    if t <= keys[0]["t"]:
        return keys[0]
    for a, b in zip(keys, keys[1:]):
        if a["t"] <= t <= b["t"]:
            f = 0.0 if b["t"] == a["t"] else (t - a["t"]) / (b["t"] - a["t"])
            return {k: a[k] + (b[k] - a[k]) * f for k in ("x", "y", "w", "h")}
    return keys[-1]


def _ass_text(text: str, W: int, H: int, font: str, centre_y: int) -> str:
    """Big words with one yellow accent, a soft dark glow behind and a drop shadow."""
    words = text.upper().split()
    size = int(H * (0.082 if H > W else 0.125))
    hi = max(range(len(words)), key=lambda i: len(words[i])) if words else -1   # the longest word in yellow
    body = " ".join(("{\\c&H0000D7FF&}" + w + "{\\c&H00FFFFFF&}") if i == hi else w for i, w in enumerate(words))
    plain = " ".join(words)
    pos = "\\an5\\pos(%d,%d)" % (W // 2, centre_y)
    glow = max(8, size // 4)
    return (
        "[Script Info]\nScriptType: v4.00+\n"
        f"PlayResX: {W}\nPlayResY: {H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
        "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: T,{font},{size},&H00FFFFFF,&H000000FF,&H00101010,&H78000000,-1,0,0,0,100,100,1,0,1,"
        f"{max(3, size // 14)},{max(3, size // 16)},5,{int(W * 0.06)},{int(W * 0.06)},0,1\n\n"
        "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
        # a soft dark glow under the letters
        f"Dialogue: 0,0:00:00.00,0:00:05.00,T,,0,0,0,,{{{pos}\\bord{glow}\\blur{glow}\\3c&H000000&\\3a&H50&\\1a&HFF&\\shad0}}{plain}\n"
        f"Dialogue: 1,0:00:00.00,0:00:05.00,T,,0,0,0,,{{{pos}\\blur0.6}}{body}\n"
    )


def polish(frame, from_top: bool, dark_from: float | None = None):
    """The "edited" look: a little more contrast and colour, sharpening, a soft vignette,
    and a dark gradient fading in from the bottom (or top) for the words to sit on.
    dark_from: how far from the edge (0..1) the gradient must already be fully dark (old captions)."""
    import cv2
    import numpy as np
    img = frame.astype(np.float32) / 255.0
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    hsv[..., 1] = np.clip(hsv[..., 1] * 1.12, 0, 1)
    img = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
    img = np.clip((img - 0.5) * 1.08 + 0.5, 0, 1)                       # contrast
    blur = cv2.GaussianBlur(img, (0, 0), 2.0)
    img = np.clip(img * 1.45 - blur * 0.45, 0, 1)                       # sharpen
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2)
    img *= (1.0 - 0.28 * np.clip(r - 0.55, 0, 1) ** 1.5)[..., None]    # vignette
    # gradient: transparent at `start`, near-black at the edge (smoothstep)
    y = (yy[:, :1] / h)[:, 0]
    d = 1.0 - y if not from_top else y          # distance from the gradient's edge
    full = 0.10 if dark_from is None else min(0.6, dark_from)   # fully dark from the edge up to here
    fade = 0.38 if dark_from is None else 0.22                  # then fades out over this much
    t = np.clip((full + fade - d) / fade, 0, 1)
    alpha = (t * t * (3 - 2 * t)) * (0.9 if dark_from is None else 1.0)
    img = img * (1 - alpha)[:, None, None] + np.array([0.04, 0.03, 0.03], np.float32) * alpha[:, None, None]
    return (img * 255).astype(np.uint8)


def sample_frames(video: Path, offset: float, times: list[float], keys, aspect: float, tmp: Path, src_h: float | None = None):
    """Small frames (360 px tall) at the given clip times, decoded in one ffmpeg pass,
    cropped like the clip when crop keys are given. Yields (clip time, BGR frame)."""
    import shutil
    import cv2
    if not times:
        return
    tmp.mkdir(parents=True, exist_ok=True)
    try:
        from concurrent.futures import ThreadPoolExecutor

        def one(it):   # a fast jump to the time: input seeking, one small frame
            i, t = it
            out = tmp / f"s{i:04d}.jpg"
            subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-ss", f"{offset + t:.3f}", "-i", str(video),
                            "-frames:v", "1", "-vf", "scale=-2:360", "-q:v", "4", str(out)], capture_output=True)
            return t, out
        with ThreadPoolExecutor(6) as ex:
            got = list(ex.map(one, enumerate(times)))
        for t, f in got:
            frame = cv2.imread(str(f)) if f.exists() else None
            if frame is None:
                continue
            if keys is not None:
                frame = _crop_small(frame, keys, t, aspect, src_h)
            yield t, frame
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _crop_small(frame, keys, t, aspect, src_h: float | None = None):
    fh, fw = frame.shape[:2]
    c = _crop_at(keys, t)
    if c and keys:
        sh = src_h or max(k["y"] + k["h"] for k in keys)   # source height the keys are in
        k = fh / max(1.0, sh)
        x, y, cw, ch = int(c["x"] * k), int(c["y"] * k), int(c["w"] * k), int(c["h"] * k)
        x, y = max(0, x), max(0, y)
        cw, ch = min(fw - x, cw), min(fh - y, ch)
        if cw > 8 and ch > 8:
            return frame[y:y + ch, x:x + cw]
    if fw / fh > aspect:   # no tracking: centre crop to the clip's shape
        nw = int(fh * aspect)
        return frame[:, (fw - nw) // 2:(fw - nw) // 2 + nw]
    return frame


def make_thumbnails(project_dir: Path, clip_id: str, texts: list[str], log=print) -> list[dict]:
    """Writes clips/<clip>.thumb1..3.jpg and <clip>.thumbs.json; returns the list."""
    import cv2
    from .stages.reframe import make_detector
    from .styles import get_style

    project_dir = Path(project_dir)
    clips = project_dir / "clips"
    plan = json.loads((clips / f"{clip_id}.plan.json").read_text(encoding="utf-8"))
    W, H = int(plan.get("out_w") or 1080), int(plan.get("out_h") or 1920)
    dur = max(0.0, float(plan["out"]) - float(plan["in"]))
    clean = clips / f"{clip_id}.clean.mp4"
    clip_mp4 = clips / f"{clip_id}.mp4"

    # where the frames come from: (video, times, map clip time -> video time, crop keys)
    if clean.exists():
        video, times, offset, keys = clean, free_times(dur, []), 0.0, None
        log("[thumbs] using the recap's copy without captions")
    else:
        times = free_times(dur, busy_spans(clips / f"{clip_id}.ass"))
        if len(times) >= 6 or not plan.get("source_asset"):
            video, offset, keys = clip_mp4, 0.0, None
            log(f"[thumbs] {len(times)} moments with nothing written on screen")
        else:
            src = Path(plan["source_asset"])
            if not src.exists():
                video, offset, keys, times = clip_mp4, 0.0, None, free_times(dur, [])
                log("[thumbs] the original video is gone: frames may show captions")
            else:
                video, offset, keys, times = src, float(plan["in"]), plan.get("crop_keyframes") or [], free_times(dur, [])
                log("[thumbs] captions run through this clip: frames from the original video")
    if not times:
        raise RuntimeError("This clip is too short for a thumbnail.")

    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        raise RuntimeError("Couldn't read the video to make thumbnails.")
    try:
        detector = make_detector(cv2, "yunet")
    except Exception:  # noqa: BLE001 - scoring still works on sharpness and light
        detector = (None, None)

    def grab(clip_t: float):
        cap.set(cv2.CAP_PROP_POS_MSEC, (offset + clip_t) * 1000.0)
        ok, frame = cap.read()
        if not ok or frame is None:
            return None
        if keys is not None:
            fh, fw = frame.shape[:2]
            c = _crop_at(keys, clip_t)
            if c:
                x, y = int(max(0, c["x"])), int(max(0, c["y"]))
                cw, ch = int(min(fw - x, c["w"])), int(min(fh - y, c["h"]))
                if cw > 16 and ch > 16:
                    frame = frame[y:y + ch, x:x + cw]
            else:   # no tracking: centre crop to the clip's shape
                want = W / H
                if fw / fh > want:
                    nw = int(fh * want)
                    frame = frame[:, (fw - nw) // 2:(fw - nw) // 2 + nw]
        return frame

    cands = []
    src_h = cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or None
    for t, frame in sample_frames(video, offset, times, keys, W / H, clips / f"_{clip_id}_samples", src_h):
        s, cy = score_frame(cv2, frame, detector)
        cands.append(Pick(t=offset + t, score=s, face_cy=cy, clip_t=t))
    if not cands:
        cap.release()
        raise RuntimeError("Couldn't take frames from this clip.")
    picks = choose(cands)
    log(f"[thumbs] picked {len(picks)} frames from {len(cands)}")

    texts = [" ".join(str(x).split())[:40] for x in texts if str(x).strip()] or [""]
    font = get_style("impact").font
    out = []
    for i, p in enumerate(picks, 1):
        frame = cv2.resize(grab(p.clip_t), (W, H), interpolation=cv2.INTER_LANCZOS4)
        text = texts[(i - 1) % len(texts)]
        band = cover_band(cv2, frame) if text else None
        from_top = p.face_cy is not None and p.face_cy > 0.62                  # face low: words up top
        if band and (band[0] + band[1]) / 2 < 0.45:
            from_top = True                                                   # old captions up top: cover them there
        dark = None
        if band:   # the gradient is fully dark over the old captions
            dark = ((1 - band[0]) if not from_top else band[1]) + 0.03
        frame = polish(frame, from_top, dark)
        cap_frame = clips / f"{clip_id}.thumb{i}.png"
        cv2.imwrite(str(cap_frame), frame)
        dest = clips / f"{clip_id}.thumb{i}.jpg"
        vf = "null"
        if text:
            centre = int(H * 0.80) if not from_top else int(H * 0.20)
            if band:
                centre = int((band[0] + band[1]) / 2 * H)
            (clips / f"{clip_id}.thumb{i}.ass").write_text(_ass_text(text, W, H, font, centre), encoding="utf-8")
            vf = f"ass={clip_id}.thumb{i}.ass"
        for q in (2, 4, 7, 10):
            r = subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-i", cap_frame.name, "-vf", vf, "-frames:v", "1",
                                "-q:v", str(q), "-map_metadata", "-1", dest.name], cwd=str(clips), capture_output=True)
            if r.returncode != 0:
                raise RuntimeError("Couldn't draw the thumbnail text.")
            if dest.stat().st_size <= 2_000_000:   # YouTube's limit
                break
        cap_frame.unlink(missing_ok=True)
        (clips / f"{clip_id}.thumb{i}.ass").unlink(missing_ok=True)
        out.append({"n": i, "t": round(p.clip_t, 2), "text": text, "file": dest.name})
    cap.release()
    (clips / f"{clip_id}.thumbs.json").write_text(json.dumps(out), encoding="utf-8")
    return out
