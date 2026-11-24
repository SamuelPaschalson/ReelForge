"""Stage 6: reframe (dynamic, face-tracked virtual camera).

Turns the source frame into the target aspect while keeping the subject in view:

  1. Sample the clip at ~2 fps (FFmpeg -> raw frames on a pipe, downscaled, so
     this is fast even for 4K sources).
  2. Detect faces per sample (YuNet DNN when its model is present, Haar cascade
     fallback). Pick a target per sample: the dominant face, sticky to the one
     we were already following; two similar-size faces that fit in one crop are
     framed together (two-shot).
  3. Drive a virtual camera with a deadzone: it holds still while the subject
     stays near the centre, pans smoothly when they move away (confirmed over
     several samples, so detector noise never causes jitter) and cuts hard at
     scene changes instead of sliding across them.
  4. Emit crop keyframes into the EditPlan; render interpolates them per frame.

Layout decision (reframe_mode="auto"): if faces are found in too few samples
(screen recordings, slides, b-roll) a crop would chop off content, so the clip
uses the "fit" layout (whole frame over a blurred fill) instead.
"""

from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterator

from ..media import ffmpeg_bin
from ..schemas import CropKeyframe, EditPlan, SourceMedia

ProgressFn = Callable[[str], None]

SAMPLE_FPS = 2.0
_ANALYSIS_W = 640          # detection resolution (width)
_FALLBACK_SAMPLES = 24     # cv2 seek fallback if the FFmpeg pipe fails
_MIN_FACE_RATIO = 0.3      # auto-mode: below this share of samples with a face -> fit
_DEADZONE_FRAC = 0.12      # of crop width: subject may drift this far before a pan
_CONFIRM = 2               # samples outside the deadzone before the camera moves
_PAN_S = 0.5               # pan duration
_HOLD_GAP_S = 2.5          # keep following the last position through short dropouts
_MAX_KEYFRAMES = 80


@dataclass
class Face:
    cx: float
    cy: float
    w: float
    h: float
    score: float = 1.0

    @property
    def area(self) -> float:
        return self.w * self.h


# ---------------------------------------------------------------------------
# detection
# ---------------------------------------------------------------------------
def find_yunet_model() -> str | None:
    """Locate a YuNet face-detection ONNX model (env, ./models, engine/models)."""
    env = os.environ.get("REELFORGE_YUNET_MODEL")
    if env and Path(env).exists():
        return env
    roots = [Path.cwd() / "models", Path(__file__).resolve().parents[2] / "models"]
    for root in roots:
        if root.exists():
            hits = sorted(root.glob("*yunet*.onnx")) + sorted(root.glob("*face_detection*.onnx"))
            if hits:
                return str(hits[0])
    return None


def make_detector(cv2):
    """Return (kind, detector) or (None, None). YuNet is preferred, it is far
    more accurate than Haar on profile/tilted faces and low light."""
    if hasattr(cv2, "FaceDetectorYN"):
        model = find_yunet_model()
        if model:
            try:
                return "yunet", cv2.FaceDetectorYN.create(model, "", (320, 320), 0.7, 0.3, 50)
            except Exception:  # noqa: BLE001 - fall through to Haar
                pass
    if hasattr(cv2, "CascadeClassifier") and hasattr(cv2, "data"):
        xml = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        if os.path.exists(xml):
            cc = cv2.CascadeClassifier(xml)
            if not cc.empty():
                return "haar", cc
    return None, None


def detect_faces(cv2, kind, detector, frame, scale: float) -> list[Face]:
    """Faces in a (downscaled) BGR frame, in SOURCE pixel coordinates."""
    faces: list[Face] = []
    if kind == "yunet":
        h, w = frame.shape[:2]
        detector.setInputSize((w, h))
        _, found = detector.detect(frame)
        if found is not None:
            for f in found:
                x, y, fw, fh = (float(v) for v in f[:4])
                faces.append(Face((x + fw / 2) * scale, (y + fh / 2) * scale,
                                  fw * scale, fh * scale, float(f[-1])))
    elif kind == "haar":
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        found = detector.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(36, 36))
        for (x, y, fw, fh) in found:
            faces.append(Face((x + fw / 2) * scale, (y + fh / 2) * scale, fw * scale, fh * scale))
    # Ignore specks (posters, background crowd): faces under 8% of the biggest's area.
    if faces:
        biggest = max(f.area for f in faces)
        faces = [f for f in faces if f.area >= 0.08 * biggest]
    return sorted(faces, key=lambda f: f.area, reverse=True)


def _iter_frames_ffmpeg(
    source_path: str, t_in: float, duration: float, src_w: int, src_h: int
) -> Iterator[tuple[float, "object", float]]:
    """Yield (clip-local t, BGR frame, scale-to-source) via an FFmpeg pipe."""
    import numpy as np

    aw = min(_ANALYSIS_W, src_w)
    ah = max(2, int(round(src_h * aw / src_w / 2)) * 2)
    cmd = [
        ffmpeg_bin(), "-v", "error", "-ss", f"{t_in:.3f}", "-i", source_path,
        "-t", f"{duration:.3f}", "-an",
        "-vf", f"fps={SAMPLE_FPS},scale={aw}:{ah}",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-",
    ]
    frame_bytes = aw * ah * 3
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        k = 0
        while True:
            buf = proc.stdout.read(frame_bytes)
            if len(buf) < frame_bytes:
                break
            frame = np.frombuffer(buf, dtype=np.uint8).reshape(ah, aw, 3)
            yield k / SAMPLE_FPS, frame, src_w / aw
            k += 1
    finally:
        proc.stdout.close()
        proc.wait()


def _iter_frames_cv2(cv2, source_path: str, t_in: float, duration: float):
    cap = cv2.VideoCapture(source_path)
    try:
        for i in range(_FALLBACK_SAMPLES):
            t = duration * (i + 0.5) / _FALLBACK_SAMPLES
            cap.set(cv2.CAP_PROP_POS_MSEC, (t_in + t) * 1000.0)
            ok, frame = cap.read()
            if ok and frame is not None:
                yield t, frame, 1.0
    finally:
        cap.release()


# ---------------------------------------------------------------------------
# targeting + virtual camera (pure functions, unit tested)
# ---------------------------------------------------------------------------
def choose_target(
    faces: list[Face], prev: tuple[float, float] | None, crop_w: float
) -> tuple[float, float] | None:
    if not faces:
        return None
    big = faces[0]
    if len(faces) > 1:
        second = faces[1]
        if second.area >= 0.45 * big.area:
            left = min(big.cx - big.w / 2, second.cx - second.w / 2)
            right = max(big.cx + big.w / 2, second.cx + second.w / 2)
            if right - left <= 0.85 * crop_w:  # both fit: frame the two-shot
                return (left + right) / 2, (big.cy + second.cy) / 2
    if prev is None:
        return big.cx, big.cy

    def rank(f: Face) -> float:
        dist = abs(f.cx - prev[0]) / max(crop_w, 1.0)
        return f.area / big.area - 0.6 * dist  # sticky: don't flip between people

    best = max(faces, key=rank)
    return best.cx, best.cy


def fill_gaps(
    times: list[float], targets: list[tuple[float, float] | None], hold_s: float = _HOLD_GAP_S
) -> list[tuple[float, float] | None]:
    """Hold the last known target through short detection dropouts; back-fill
    the start from the first detection."""
    out: list[tuple[float, float] | None] = list(targets)
    last, last_t = None, -1e9
    for i, (t, tg) in enumerate(zip(times, targets)):
        if tg is not None:
            last, last_t = tg, t
        elif last is not None and t - last_t <= hold_s:
            out[i] = last
    first = next((tg for tg in out if tg is not None), None)
    for i in range(len(out)):
        if out[i] is not None:
            break
        out[i] = first
    return out


def _median(values: list[float]) -> float:
    s = sorted(values)
    mid = len(s) // 2
    return s[mid] if len(s) % 2 else (s[mid - 1] + s[mid]) / 2


def camera_path(
    times: list[float],
    targets: list[tuple[float, float] | None],
    cuts: list[float],
    crop_w: float,
    crop_h: float,
    default: tuple[float, float],
    frame_dt: float = 1 / 30,
) -> list[tuple[float, float, float]]:
    """Virtual camera centre over time as [(t, cx, cy), ...] keyframes."""
    pts = [(t, tg if tg is not None else default) for t, tg in zip(times, targets)]
    if not pts:
        return [(0.0, default[0], default[1])]
    dz_x = _DEADZONE_FRAC * crop_w
    dz_y = _DEADZONE_FRAC * crop_h
    cut_list = sorted(c for c in cuts if c > 0)

    # Split samples into shots at scene cuts.
    shots: list[tuple[float, list[tuple[float, tuple[float, float]]]]] = []
    current: list[tuple[float, tuple[float, float]]] = []
    shot_start = 0.0
    ci = 0
    for t, p in pts:
        while ci < len(cut_list) and t >= cut_list[ci]:
            if current:
                shots.append((shot_start, current))
            current, shot_start = [], cut_list[ci]
            ci += 1
        current.append((t, p))
    if current:
        shots.append((shot_start, current))

    keys: list[tuple[float, float, float]] = []

    def push(t: float, x: float, y: float) -> None:
        if keys and t <= keys[-1][0]:
            t = keys[-1][0] + 1e-3
        keys.append((round(t, 3), x, y))

    for shot_start, samples in shots:
        head = samples[: min(3, len(samples))]
        cam = (_median([p[0] for _, p in head]), _median([p[1] for _, p in head]))
        if keys:  # hard cut: hold the old framing until the cut, then jump
            push(shot_start - frame_dt, keys[-1][1], keys[-1][2])
        push(shot_start, *cam)
        pending: list[tuple[float, tuple[float, float]]] = []
        for t, p in samples:
            if abs(p[0] - cam[0]) > dz_x or abs(p[1] - cam[1]) > dz_y:
                pending.append((t, p))
                if len(pending) >= _CONFIRM:
                    t0 = max(pending[0][0], keys[-1][0] + 0.05)
                    new = (_median([q[0] for _, q in pending]), _median([q[1] for _, q in pending]))
                    push(t0, *cam)
                    push(t0 + _PAN_S, *new)
                    cam, pending = new, []
            else:
                pending = []
    return keys


def to_crop_keyframes(
    path: list[tuple[float, float, float]],
    cw: int, ch: int, src_w: int, src_h: int,
) -> list[CropKeyframe]:
    """Camera centres -> clamped top-left crop windows, deduplicated + thinned."""
    out: list[CropKeyframe] = []
    for t, cx, cy in path:
        x = int(round(max(0, min(cx - cw / 2, src_w - cw))))
        y = int(round(max(0, min(cy - ch / 2, src_h - ch))))
        if out and out[-1].x == x and out[-1].y == y:
            continue  # redundant hold
        out.append(CropKeyframe(t=max(0.0, t), x=x, y=y, w=cw, h=ch))
    if len(out) > _MAX_KEYFRAMES:  # keep the expression bounded
        step = len(out) / _MAX_KEYFRAMES
        out = [out[int(i * step)] for i in range(_MAX_KEYFRAMES)]
    return out or [CropKeyframe(t=0.0, x=(src_w - cw) // 2, y=(src_h - ch) // 2, w=cw, h=ch)]


def crop_size(src_w: int, src_h: int, out_w: int, out_h: int) -> tuple[int, int]:
    """Largest window of the output aspect ratio that fits inside the source
    (even dimensions, as libx264/yuv420p require)."""
    target_ar = out_w / out_h
    src_ar = src_w / src_h
    if abs(src_ar - target_ar) < 1e-3:
        return src_w - src_w % 2, src_h - src_h % 2
    if src_ar > target_ar:
        cw = int(round(src_h * target_ar))
        cw = min(cw, src_w)
        return cw - cw % 2, src_h - src_h % 2
    ch = int(round(src_w / target_ar))
    ch = min(ch, src_h)
    return src_w - src_w % 2, ch - ch % 2


# ---------------------------------------------------------------------------
# stage entrypoint
# ---------------------------------------------------------------------------
def reframe(
    source: SourceMedia,
    plan: EditPlan,
    mode: str = "auto",
    scene_cuts: list[float] | None = None,
    progress: ProgressFn | None = None,
) -> EditPlan:
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    if not source.width or not source.height:
        plan.layout = "audio"
        plan.crop_keyframes = [CropKeyframe(t=0.0, x=0, y=0, w=plan.out_w, h=plan.out_h)]
        log("audio-only source, audiogram layout")
        return plan

    src_w, src_h = source.width, source.height
    cw, ch = crop_size(src_w, src_h, plan.out_w, plan.out_h)

    if (cw, ch) == (src_w - src_w % 2, src_h - src_h % 2):
        plan.layout = "crop"
        plan.crop_keyframes = [CropKeyframe(t=0.0, x=0, y=0, w=cw, h=ch)]
        log(f"crop {cw}x{ch} (source already {plan.aspect}; no reframe needed)")
        return plan

    if mode == "fit":
        plan.layout = "fit"
        plan.crop_keyframes = [CropKeyframe(t=0.0, x=0, y=0, w=src_w, h=src_h)]
        log("fit layout (whole frame over blurred fill)")
        return plan

    import cv2  # local import: only the video path needs OpenCV

    kind, detector = make_detector(cv2)
    duration = max(0.05, plan.duration)
    times: list[float] = []
    raw: list[tuple[float, float] | None] = []
    hits = 0

    if detector is None:
        log("no face detector available, centred crop")
    else:
        def run(frames) -> None:
            nonlocal hits
            prev = None
            for t, frame, scale in frames:
                faces = detect_faces(cv2, kind, detector, frame, scale)
                tg = choose_target(faces, prev, cw)
                if tg is not None:
                    hits += 1
                    prev = tg
                times.append(t)
                raw.append(tg)

        try:
            run(_iter_frames_ffmpeg(source.path, plan.in_, duration, src_w, src_h))
        except Exception as exc:  # noqa: BLE001 - fall back to cv2 seeking
            log(f"frame pipe failed ({exc}); using OpenCV seek sampling")
            times.clear(); raw.clear(); hits = 0
        if not times:
            run(_iter_frames_cv2(cv2, source.path, plan.in_, duration))

    ratio = hits / len(times) if times else 0.0
    wide = (src_w / src_h) / (plan.out_w / plan.out_h) > 1.25
    if mode == "auto" and ratio < _MIN_FACE_RATIO and wide:
        plan.layout = "fit"
        plan.crop_keyframes = [CropKeyframe(t=0.0, x=0, y=0, w=src_w, h=src_h)]
        log(f"faces in {hits}/{len(times)} samples, fit layout keeps the whole frame")
        return plan

    default = (src_w / 2, src_h / 2)
    targets = fill_gaps(times, raw)
    local_cuts = [c - plan.in_ for c in (scene_cuts or []) if plan.in_ < c < plan.out]
    fps = source.fps or 30.0
    path = camera_path(times, targets, local_cuts, cw, ch, default, frame_dt=1.0 / fps)
    plan.layout = "crop"
    plan.crop_keyframes = to_crop_keyframes(path, cw, ch, src_w, src_h)
    moves = max(0, len(plan.crop_keyframes) - 1)
    log(f"face ({kind}) in {hits}/{len(times)} samples; crop {cw}x{ch}, "
        f"{moves} camera move{'s' if moves != 1 else ''}, {len(local_cuts)} scene cut(s)")
    return plan
