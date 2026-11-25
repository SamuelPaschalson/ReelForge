"""Stage 6 — reframe (multi-speaker aware).

Instead of one averaged crop (which lands in dead space when several people are
on screen), we:
  1. detect every face across the clip (YuNet on OpenCV 5, Haar on <=4),
  2. cluster detections into persistent people by horizontal position,
  3. compose a split layout — 1 person: full-frame portrait; 2: stacked halves;
     3+: a large top panel (most-present speaker) over two bottom panels —
     each panel cropped tightly on that person's face.

This matches how tools like Vizard frame reaction/interview content. Dynamic
per-panel panning is a later refinement; people in these shots are mostly
stationary, so a face-centered crop per panel is the big win.

Falls back to a centered crop when there's no detector/model or no faces.
"""

from __future__ import annotations

import os
import statistics
from pathlib import Path
from typing import Callable

from ..schemas import Panel, SourceMedia, EditPlan

ProgressFn = Callable[[str], None]

SAMPLE_INTERVAL = 0.5     # seconds between face samples
MAX_SAMPLES = 90
HEAD_SCALE = 3.8          # crop height ≈ face height × this (head + shoulders)
FACE_Y = 0.40            # face sits this fraction from the panel top
CLUSTER_GAP = 0.10       # new person when x-centers differ by > this × width
MIN_PRESENCE = 0.15      # a person must appear in ≥ this fraction of detections
MAX_PEOPLE = 3


def _find_yunet_model() -> str | None:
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


def _make_detector(cv2):
    if hasattr(cv2, "CascadeClassifier") and hasattr(cv2, "data"):
        xml = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        if os.path.exists(xml):
            cc = cv2.CascadeClassifier(xml)
            if not cc.empty():
                return "haar", cc
    if hasattr(cv2, "FaceDetectorYN"):
        model = _find_yunet_model()
        if model:
            det = cv2.FaceDetectorYN.create(model, "", (320, 320), 0.6)
            return "yunet", det
    return None, None


def _detect_boxes(cv2, kind, detector, frame):
    """Return [(x, y, w, h), ...] for all faces in a BGR frame."""
    if kind == "haar":
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = detector.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(50, 50))
        return [(int(x), int(y), int(w), int(h)) for (x, y, w, h) in faces]
    if kind == "yunet":
        h, w = frame.shape[:2]
        detector.setInputSize((w, h))
        _, faces = detector.detect(frame)
        out = []
        if faces is not None:
            for f in faces:
                x, y, fw, fh = f[:4]
                if fw > 0 and fh > 0:
                    out.append((int(x), int(y), int(fw), int(fh)))
        return out
    return []


def _crop_size(src_w, src_h, out_w, out_h):
    """Largest window of the output aspect that fits inside the source."""
    ar = out_w / out_h
    if src_w / src_h > ar:
        cw = int(round(src_h * ar))
        return min(cw, src_w), src_h
    ch = int(round(src_w / ar))
    return src_w, min(ch, src_h)


def _even(n):
    n = int(round(n))
    return n - (n % 2)


def _centered_panel(src_w, src_h, out_w, out_h) -> Panel:
    cw, ch = _crop_size(src_w, src_h, out_w, out_h)
    return Panel(sx=(src_w - cw) // 2, sy=(src_h - ch) // 2, sw=cw, sh=ch,
                 dx=0, dy=0, dw=out_w, dh=out_h)


def _panel_for(person, src_w, src_h, dx, dy, dw, dh) -> Panel:
    par = dw / dh
    ch = min(src_h, _even(person["h"] * HEAD_SCALE))
    cw = _even(ch * par)
    if cw > src_w:
        cw = _even(src_w)
        ch = min(src_h, _even(cw / par))
    cw = max(2, cw); ch = max(2, ch)
    sx = max(0, min(_even(person["cx"] - cw / 2), src_w - cw))
    sy = max(0, min(_even(person["cy"] - ch * FACE_Y), src_h - ch))
    return Panel(sx=sx, sy=sy, sw=cw, sh=ch, dx=dx, dy=dy, dw=dw, dh=dh)


def _cluster_people(dets, src_w):
    """Group (cx, cy, h) detections into people by x-position."""
    gap = CLUSTER_GAP * src_w
    ordered = sorted(dets, key=lambda d: d[0])
    groups, cur = [], [ordered[0]]
    for d in ordered[1:]:
        if d[0] - cur[-1][0] > gap:
            groups.append(cur); cur = [d]
        else:
            cur.append(d)
    groups.append(cur)

    total = len(dets)
    people = []
    for g in groups:
        if len(g) < max(3, MIN_PRESENCE * total):
            continue
        people.append({
            "cx": statistics.median(d[0] for d in g),
            "cy": statistics.median(d[1] for d in g),
            "h": statistics.median(d[2] for d in g),
            "count": len(g),
        })
    people.sort(key=lambda p: (p["count"], p["h"]), reverse=True)
    return people


def _layout(people, src_w, src_h, out_w, out_h):
    n = len(people)
    if n == 1:
        return [_panel_for(people[0], src_w, src_h, 0, 0, out_w, out_h)]
    if n == 2:
        h0 = _even(out_h / 2)
        return [
            _panel_for(people[0], src_w, src_h, 0, 0, out_w, h0),
            _panel_for(people[1], src_w, src_h, 0, h0, out_w, out_h - h0),
        ]
    # 3: large top (most-present speaker) + two bottom, left→right by position
    top = people[0]
    bottom = sorted(people[1:3], key=lambda p: p["cx"])
    top_h = _even(out_h / 2)
    bot_h = out_h - top_h
    half = _even(out_w / 2)
    return [
        _panel_for(top, src_w, src_h, 0, 0, out_w, top_h),
        _panel_for(bottom[0], src_w, src_h, 0, top_h, half, bot_h),
        _panel_for(bottom[1], src_w, src_h, half, top_h, out_w - half, bot_h),
    ]


def reframe(source: SourceMedia, plan: EditPlan, progress: ProgressFn | None = None,
            multi_speaker: bool = True) -> EditPlan:
    def log(msg):
        if progress:
            progress(msg)

    src_w = source.width or plan.out_w
    src_h = source.height or plan.out_h
    out_w, out_h = plan.out_w, plan.out_h

    if not source.width:  # audio-only
        plan.panels = [_centered_panel(src_w, src_h, out_w, out_h)]
        return plan

    import cv2  # local import: only the video path needs OpenCV

    kind, detector = _make_detector(cv2)
    if detector is None:
        log("no face detector (OpenCV 5 w/o YuNet model) — centered crop")
        plan.panels = [_centered_panel(src_w, src_h, out_w, out_h)]
        return plan

    dets = []
    cap = cv2.VideoCapture(source.path)
    try:
        dur = max(0.1, plan.out - plan.in_)
        n = min(MAX_SAMPLES, max(8, int(dur / SAMPLE_INTERVAL)))
        for i in range(n):
            t = plan.in_ + dur * (i + 0.5) / n
            cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            for (x, y, w, h) in _detect_boxes(cv2, kind, detector, frame):
                dets.append((x + w / 2.0, y + h / 2.0, h))
    finally:
        cap.release()

    if not dets:
        log("no faces detected — centered crop")
        plan.panels = [_centered_panel(src_w, src_h, out_w, out_h)]
        return plan

    people = _cluster_people(dets, src_w)[:MAX_PEOPLE]
    if not people:
        plan.panels = [_centered_panel(src_w, src_h, out_w, out_h)]
        log("faces too scattered — centered crop")
        return plan

    # Lower tiers get a single face-tracked crop; higher tiers get the split layout.
    if not multi_speaker:
        people = people[:1]
        log("single-speaker crop (tier)")

    plan.panels = _layout(people, src_w, src_h, out_w, out_h)
    log(f"{len(people)} speaker panel(s) ({kind})")
    return plan
