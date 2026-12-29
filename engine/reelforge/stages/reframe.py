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

Split screen (multi-speaker, portrait outputs): when several people are on
screen together but too far apart for one crop (the classic multi-person
podcast / reaction wide shot), those shots become speaker panels — 2 stacked,
3 as one-over-two, 4 as a 2x2 grid, 5 as two-over-three — each cropped tightly
on one face. The split is anchored on the WIDEST co-present pair (the two a
single crop can't contain), then any other consistently-present person earns
their own panel, up to five. It is decided per shot, so a multi-cam podcast
that cuts to a close-up keeps the tracked camera there and returns to the split
on the wide shot. reframe_mode="split" asks for it more eagerly; "crop" never
splits. (Panel geometry adapted from the web_dashboard branch.)
"""

from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterator

from ..media import ffmpeg_bin
from ..schemas import CropKeyframe, EditPlan, Panel, SourceMedia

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
# active speaker
MOTION_FPS = 6.0           # frames analysed for mouth movement (faces detected every 3rd)
_MIN_ACTIVITY = 1.6        # mean pixel change in the mouth region that counts as talking
_SPEAKER_MARGIN = 1.35     # the talker must move clearly more than the others
_MIN_HOLD_S = 1.5          # hold a speaker at least this long before switching
# split screen
_SPLIT_PRESENCE = {"auto": 0.5, "split": 0.3}  # share of a shot's samples with both speakers
_CLUSTER_GAP = 0.12        # of source width: faces closer than this are one person
_HEAD_SCALE = 3.4          # panel source height = face height x this
MAX_UPSCALE = 2.0          # never enlarge a panel more than this (soft beyond it)
_FACE_Y = 0.40             # face centre sits this far down its panel
_TWO_SHOT_FIT = 0.85       # both faces fit one crop within this share of its width -> no split
_MIN_SPLIT_SHOT_S = 1.0


@dataclass
class Face:
    cx: float
    cy: float
    w: float
    h: float
    score: float = 1.0
    activity: float = 0.0   # mouth-region motion (who is talking), filled during sampling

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


# Face detector tiers matched to the speech-model tiers (SCRFD is stronger than
# YuNet, and ships in three sizes). "auto" picks one from the Whisper model.
_FACE_TIER = {
    "tiny": "scrfd_500m", "tiny.en": "scrfd_500m", "base": "scrfd_500m", "base.en": "scrfd_500m",
    "small": "scrfd_2.5g", "small.en": "scrfd_2.5g", "medium": "scrfd_2.5g", "medium.en": "scrfd_2.5g",
    "large-v3": "scrfd_10g", "large-v3-turbo": "scrfd_10g", "distil-large-v3.5": "scrfd_10g",
}


def resolve_face_model(face_model: str, whisper_model: str = "") -> str:
    """'auto' -> an SCRFD tier matched to the speech model; else pass it through."""
    fm = (face_model or "auto").strip()
    if fm != "auto":
        return fm
    return _FACE_TIER.get(whisper_model, "scrfd_2.5g")


def find_scrfd_model(tier: str) -> str | None:
    """Locate models/<tier>.onnx (env, ./models, engine/models)."""
    env = os.environ.get("REELFORGE_SCRFD_MODEL")
    if env and Path(env).exists():
        return env
    roots = [Path.cwd() / "models", Path(__file__).resolve().parents[2] / "models"]
    for root in roots:
        p = root / f"{tier}.onnx"
        if p.exists():
            return str(p)
    return None


def make_detector(cv2, face_model: str = "yunet"):
    """Return (kind, detector) or (None, None). Prefer SCRFD (stronger, tiered)
    when a tier is requested and its model is present; otherwise YuNet, then Haar.
    Any load failure (e.g. out of memory on a small box) falls through."""
    fm = (face_model or "yunet").strip().lower()
    if fm.startswith("scrfd"):
        path = find_scrfd_model(fm)
        if path:
            try:
                from .scrfd import SCRFD
                return "scrfd", SCRFD(path)
            except Exception:  # noqa: BLE001 - onnxruntime missing / OOM: fall back to YuNet
                pass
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
    elif kind == "scrfd":
        for cx, cy, fw, fh, sc in detector.detect(frame):  # already centre coords
            faces.append(Face(cx * scale, cy * scale, fw * scale, fh * scale, float(sc)))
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
    source_path: str, t_in: float, duration: float, src_w: int, src_h: int, fps: float = SAMPLE_FPS,
) -> Iterator[tuple[float, "object", float]]:
    """Yield (clip-local t, BGR frame, scale-to-source) via an FFmpeg pipe."""
    import numpy as np

    aw = min(_ANALYSIS_W, src_w)
    ah = max(2, int(round(src_h * aw / src_w / 2)) * 2)
    cmd = [
        ffmpeg_bin(), "-v", "error", "-ss", f"{t_in:.3f}", "-i", source_path,
        "-t", f"{duration:.3f}", "-an",
        "-vf", f"fps={fps},scale={aw}:{ah}",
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
            yield k / fps, frame, src_w / aw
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
def mouth_energy(cv2, diff, face: Face, scale: float) -> float:
    """Mean frame-to-frame change in the mouth area of a face (downscaled coords)."""
    h, w = diff.shape[:2]
    x0 = int(max(0, (face.cx - 0.32 * face.w) / scale))
    x1 = int(min(w, (face.cx + 0.32 * face.w) / scale))
    y0 = int(max(0, (face.cy + 0.12 * face.h) / scale))
    y1 = int(min(h, (face.cy + 0.55 * face.h) / scale))
    if x1 - x0 < 2 or y1 - y0 < 2:
        return 0.0
    return float(diff[y0:y1, x0:x1].mean())


def active_speaker(faces: list[Face], speaking: bool) -> Face | None:
    """The face that is clearly talking, among faces big enough to matter."""
    if not speaking or len(faces) < 2:
        return None
    big = faces[0]
    cands = sorted((f for f in faces if f.area >= 0.3 * big.area), key=lambda f: f.activity, reverse=True)
    if len(cands) < 2:
        return None
    top, second = cands[0], cands[1]
    if top.activity >= _MIN_ACTIVITY and top.activity >= _SPEAKER_MARGIN * max(second.activity, 0.1):
        return top
    return None


def choose_target(
    faces: list[Face], prev: tuple[float, float] | None, crop_w: float, speaking: bool = False,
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
    talker = active_speaker(faces, speaking)
    if talker is not None:  # follow whoever is talking, not just the biggest face
        return talker.cx, talker.cy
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
# split screen (pure functions, unit tested)
# ---------------------------------------------------------------------------
def _even(n: float) -> int:
    n = int(round(n))
    return n - (n % 2)


def cluster_people(samples: list[list[Face]], src_w: int) -> list[dict]:
    """Group every detection by horizontal position into people, most present first."""
    dets = sorted((f.cx, f.cy, f.h, f.w) for faces in samples for f in faces)
    if not dets:
        return []
    gap = _CLUSTER_GAP * src_w
    groups: list[list[tuple]] = [[dets[0]]]
    for d in dets[1:]:
        if d[0] - groups[-1][-1][0] > gap:
            groups.append([d])
        else:
            groups[-1].append(d)
    people = [{
        "cx": _median([d[0] for d in g]), "cy": _median([d[1] for d in g]),
        "h": _median([d[2] for d in g]), "w": _median([d[3] for d in g]), "n": len(g),
    } for g in groups]
    return sorted(people, key=lambda p: p["n"], reverse=True)


def _present(person: dict, faces: list[Face], src_w: int) -> bool:
    return any(abs(f.cx - person["cx"]) <= _CLUSTER_GAP * src_w for f in faces)


def panel_for(person: dict, src_w: int, src_h: int, dx: int, dy: int, dw: int, dh: int) -> Panel:
    """Source window around one person's head with the destination's aspect."""
    par = dw / dh
    ch = min(src_h, _even(person["h"] * _HEAD_SCALE))
    # Never enlarge a face panel more than MAX_UPSCALE times: past that, a
    # 720p source turns soft. Frame a little wider instead (more shoulders).
    ch = max(ch, min(src_h, _even(dh / MAX_UPSCALE)))
    cw = _even(ch * par)
    if cw > src_w:
        cw = _even(src_w)
        ch = min(src_h, _even(cw / par))
    cw, ch = max(2, cw), max(2, ch)
    sx = max(0, min(_even(person["cx"] - cw / 2), src_w - cw))
    sy = max(0, min(_even(person["cy"] - ch * _FACE_Y), src_h - ch))
    return Panel(sx=sx, sy=sy, sw=cw, sh=ch, dx=dx, dy=dy, dw=dw, dh=dh)


# How many panels sit on each stacked row (top -> bottom) for a given speaker
# count. 2 stacked, 3 as one-over-two, 4 as a 2x2 grid, 5 as two-over-three.
_GRID_ROWS = {1: [1], 2: [1, 1], 3: [1, 2], 4: [2, 2], 5: [2, 3]}


def split_layout(people: list[dict], src_w: int, src_h: int, out_w: int, out_h: int) -> list[Panel]:
    """Tile 2-5 speaker panels over the portrait canvas. The most-present
    speaker(s) take the top row; within a row, panels sit left-to-right so the
    on-screen arrangement matches the source. Each panel is cropped tightly on
    one person's head (panel_for)."""
    n = max(1, min(5, len(people)))
    people = sorted(people[:n], key=lambda p: p["n"], reverse=True)
    rows = _GRID_ROWS[n]
    nrows = len(rows)
    y_bounds = [_even(out_h * r / nrows) for r in range(nrows + 1)]
    y_bounds[-1] = _even(out_h)
    panels: list[Panel] = []
    idx = 0
    for r, cols in enumerate(rows):
        y0, y1 = y_bounds[r], y_bounds[r + 1]
        group = sorted(people[idx:idx + cols], key=lambda p: p["cx"])  # left-to-right in the row
        idx += cols
        x_bounds = [_even(out_w * c / cols) for c in range(cols + 1)]
        x_bounds[-1] = _even(out_w)
        for c, person in enumerate(group):
            x0, x1 = x_bounds[c], x_bounds[c + 1]
            panels.append(panel_for(person, src_w, src_h, x0, y0, x1 - x0, y1 - y0))
    return panels


def plan_split(
    times: list[float],
    samples: list[list[Face]],
    cuts: list[float],
    duration: float,
    src_w: int,
    src_h: int,
    out_w: int,
    out_h: int,
    crop_w: float,
    mode: str = "auto",
) -> tuple[list[Panel], list[tuple[float, float]]]:
    """Decide which shots become split screen. Returns (panels, clip-local ranges)."""
    if mode not in _SPLIT_PRESENCE or out_h <= out_w or len(times) < 2:
        return [], []
    people = cluster_people(samples, src_w)
    total = max(1, len(samples))
    # A "person" must appear in a meaningful share of the clip (not a poster / passer-by).
    people = [p for p in people if p["n"] >= max(2, 0.2 * total)][:6]
    if len(people) < 2:
        return [], []
    # The speakers are the pair seen together most often, not just the most
    # frequent faces: in a multi-cam edit the close-up is a different "person"
    # position that never shares a frame with the wide shot. Among equally
    # co-present pairs, anchor on the WIDEST one (the two people a single crop
    # can't contain) so a 3-5 person wide shot splits instead of framing an
    # arbitrary adjacent pair that happens to fit.
    def together(p: dict, q: dict) -> int:
        return sum(1 for faces in samples if _present(p, faces, src_w) and _present(q, faces, src_w))

    def pair_span(p: dict, q: dict) -> float:
        lo = min(p["cx"] - p["w"] / 2, q["cx"] - q["w"] / 2)
        hi = max(p["cx"] + p["w"] / 2, q["cx"] + q["w"] / 2)
        return hi - lo

    pairs = [(together(p, q), pair_span(p, q), i, j)
             for i, p in enumerate(people) for j, q in enumerate(people) if i < j]
    best, _, i, j = max(pairs)
    if best < 2:
        return [], []
    a, b = sorted((people[i], people[j]), key=lambda p: p["cx"])
    # Everyone else, most-present first: each may earn their own panel (up to 5
    # total) if they are on screen for a meaningful share of the split shots.
    others = [p for k, p in enumerate(people) if k not in (i, j)]
    span = (b["cx"] + b["w"] / 2) - (a["cx"] - a["w"] / 2)
    if mode == "auto" and span <= _TWO_SHOT_FIT * crop_w:
        return [], []  # a normal two-shot crop already shows both
    need = _SPLIT_PRESENCE[mode]

    bounds = [0.0, *sorted(c for c in cuts if 0 < c < duration), duration]
    ranges: list[tuple[float, float]] = []
    extra_hits = [0] * len(others)
    split_samples = 0
    for s0, s1 in zip(bounds, bounds[1:]):
        if s1 - s0 < _MIN_SPLIT_SHOT_S:
            continue
        shot = [faces for t, faces in zip(times, samples) if s0 <= t < s1]
        if not shot:
            continue
        both = sum(1 for faces in shot if _present(a, faces, src_w) and _present(b, faces, src_w))
        if both / len(shot) >= need:
            if ranges and abs(ranges[-1][1] - s0) < 1e-6:
                ranges[-1] = (ranges[-1][0], s1)
            else:
                ranges.append((s0, s1))
            split_samples += both
            for oi, p in enumerate(others):
                extra_hits[oi] += sum(1 for faces in shot if _present(p, faces, src_w))
    if not ranges:
        return [], []
    # Add extra speakers (3rd, 4th, 5th panel) only while they are present as
    # often as the main pair is together, so a passer-by never splits the frame.
    use = [a, b]
    for oi, p in enumerate(others):
        if split_samples and extra_hits[oi] / split_samples >= need:
            use.append(p)
        if len(use) >= 5:
            break
    return split_layout(use, src_w, src_h, out_w, out_h), [(round(r0, 3), round(r1, 3)) for r0, r1 in ranges]


# ---------------------------------------------------------------------------
# stage entrypoint
# ---------------------------------------------------------------------------
def reframe(
    source: SourceMedia,
    plan: EditPlan,
    mode: str = "auto",
    scene_cuts: list[float] | None = None,
    progress: ProgressFn | None = None,
    speech: list[tuple[float, float]] | None = None,
    layout_lock: str = "auto",
    border: str = "none",
    layout_strict: bool = False,
    face_model: str = "yunet",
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

    kind, detector = make_detector(cv2, face_model)
    if kind:
        log(f"face detector: {kind}{'' if kind != 'scrfd' else ' (' + face_model + ')'}")
    duration = max(0.05, plan.duration)
    times: list[float] = []
    raw: list[tuple[float, float] | None] = []
    seen: list[list[Face]] = []
    hits = 0

    if detector is None:
        log("no face detector available, centred crop")
    else:
        def speaking_at(t: float) -> bool:
            if speech is None:
                return True
            return any(a - 0.2 <= t <= b + 0.2 for a, b in speech)

        def run(frames) -> None:
            nonlocal hits
            prev = None
            for t, frame, scale in frames:
                faces = detect_faces(cv2, kind, detector, frame, scale)
                tg = choose_target(faces, prev, cw, speaking_at(t))
                if tg is not None:
                    hits += 1
                    prev = tg
                times.append(t)
                raw.append(tg)
                seen.append(faces)

        def run_motion(frames) -> None:
            """Detect faces at 2 fps, measure mouth movement at 6 fps in between,
            so the camera can follow whoever is talking."""
            nonlocal hits
            prev = None
            step = max(1, round(MOTION_FPS / SAMPLE_FPS))
            pending = None  # [t, faces, energy sums, frame count, scale]
            prev_gray = None

            switch = {"cand": None, "n": 0, "since": -1e9}

            def finalize(p):
                nonlocal prev, hits
                t, faces, sums, n, _ = p
                for f, e in zip(faces, sums):
                    f.activity = e / n if n else 0.0
                tg = choose_target(faces, prev, cw, speaking_at(t))
                # Speaker switches need two agreeing samples (~1s) and the camera
                # holds each speaker at least _MIN_HOLD_S: no ping-ponging.
                if tg is not None and prev is not None and abs(tg[0] - prev[0]) > 0.25 * cw:
                    c = switch["cand"]
                    same = c is not None and abs(c[0] - tg[0]) <= 0.15 * cw
                    switch["cand"], switch["n"] = tg, (switch["n"] + 1 if same else 1)
                    if switch["n"] < 2 or t - switch["since"] < _MIN_HOLD_S:
                        tg = prev
                    else:
                        switch["since"], switch["cand"], switch["n"] = t, None, 0
                elif tg is not None:
                    switch["cand"], switch["n"] = None, 0
                if tg is not None:
                    hits += 1
                    prev = tg
                times.append(t)
                raw.append(tg)
                seen.append(faces)

            for k, (t, frame, scale) in enumerate(frames):
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                if k % step == 0:
                    if pending:
                        finalize(pending)
                    faces = detect_faces(cv2, kind, detector, frame, scale)
                    pending = [t, faces, [0.0] * len(faces), 0, scale]
                elif pending and prev_gray is not None and pending[1]:
                    diff = cv2.absdiff(gray, prev_gray)
                    for j, f in enumerate(pending[1]):
                        pending[2][j] += mouth_energy(cv2, diff, f, pending[4])
                    pending[3] += 1
                prev_gray = gray
            if pending:
                finalize(pending)

        try:
            run_motion(_iter_frames_ffmpeg(source.path, plan.in_, duration, src_w, src_h, fps=MOTION_FPS))
        except Exception as exc:  # noqa: BLE001 - fall back to cv2 seeking
            log(f"frame pipe failed ({exc}); using OpenCV seek sampling")
            times.clear(); raw.clear(); seen.clear(); hits = 0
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

    if mode == "smart":
        from .smartlayout import plan_smart
        people = [p for p in cluster_people(seen, src_w) if p["n"] >= max(2, 0.2 * max(1, len(seen)))][:6]
        # Sentence boundaries to switch layouts on: the edges of each speech run
        # (the pauses between them are where sentences/clauses break).
        sent_bounds = sorted({round(t, 3) for a, b in (speech or []) for t in (a, b)}) if speech else None
        segs = plan_smart(times, seen, people, local_cuts, duration, src_w, src_h, plan.out_w, plan.out_h,
                          lock=layout_lock, border=border, cluster_gap=_CLUSTER_GAP,
                          strict=layout_strict, boundaries=sent_bounds)
        if segs:
            from ..schemas import Segment
            plan.layout = "smart"
            plan.border = border
            plan.segments = [Segment(start=a, end=b, layout=lay, panels=pan) for a, b, lay, pan in segs]
            used = sorted({lay for _, _, lay, _ in segs})
            log(f"smart layouts: {len(segs)} segment(s) using {', '.join(used)}, solo elsewhere")
        else:
            log("smart layouts: one speaker on screen, tracked crop")
        return plan

    if mode in ("auto", "split"):
        panels, ranges = plan_split(times, seen, local_cuts, duration, src_w, src_h,
                                    plan.out_w, plan.out_h, cw, mode)
        if panels:
            plan.layout = "split"
            plan.panels = panels
            plan.split_ranges = ranges
            covered = sum(r1 - r0 for r0, r1 in ranges)
            log(f"split screen: {len(panels)} speakers for {covered:.1f}s of {duration:.1f}s")
        elif mode == "split":
            log("split screen requested, but no two speakers were on screen together; tracked crop")
    return plan
