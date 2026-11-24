"""Stage 6 — reframe.

Compute the crop window that turns the source frame into the target aspect
while keeping the speaker's face in view. v1 uses a STATIC per-clip crop placed
at the smoothed median face position across sampled frames — deterministic and
reliable. Dynamic panning (multiple keyframes) is a deliberate Phase-2 upgrade;
the EditPlan already stores a keyframe list so that change is additive.

Face detection uses OpenCV's bundled Haar cascade (no model download, CPU-only).
If no face is found, we fall back to a centered crop — never fail the clip.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Callable

from ..schemas import CropKeyframe, EditPlan, SourceMedia

ProgressFn = Callable[[str], None]

_SAMPLES = 12  # frames sampled across the clip to locate the face


def _find_yunet_model() -> str | None:
    """Locate a YuNet face-detection ONNX model (OpenCV 5's detector).

    Looked up from REELFORGE_YUNET_MODEL, then a ./models dir next to the engine
    or CWD. If absent, face detection is skipped (centered crop) — never fatal.
    """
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
    """Return (kind, detector) across OpenCV versions, or (None, None).

    OpenCV <=4 exposes Haar `CascadeClassifier`; OpenCV 5 removed it in favour of
    the DNN `FaceDetectorYN` (YuNet), which needs a model file. We support both
    and degrade to a centered crop when neither is available.
    """
    if hasattr(cv2, "CascadeClassifier") and hasattr(cv2, "data"):
        xml = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        if os.path.exists(xml):
            cc = cv2.CascadeClassifier(xml)
            if not cc.empty():
                return "haar", cc
    if hasattr(cv2, "FaceDetectorYN"):
        model = _find_yunet_model()
        if model:
            det = cv2.FaceDetectorYN.create(model, "", (320, 320), 0.7)
            return "yunet", det
    return None, None


def _detect_center(cv2, kind, detector, frame) -> tuple[float, float] | None:
    """Largest face center in a BGR frame, or None."""
    if kind == "haar":
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = detector.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(60, 60))
        if len(faces):
            x, y, w, h = max(faces, key=lambda f: f[2] * f[3])
            return x + w / 2, y + h / 2
        return None
    if kind == "yunet":
        h, w = frame.shape[:2]
        detector.setInputSize((w, h))
        _, faces = detector.detect(frame)
        if faces is not None and len(faces):
            x, y, fw, fh = max(faces, key=lambda f: f[2] * f[3])[:4]
            return float(x + fw / 2), float(y + fh / 2)
        return None
    return None


def _crop_size(src_w: int, src_h: int, out_w: int, out_h: int) -> tuple[int, int]:
    """Largest window of the output aspect ratio that fits inside the source."""
    target_ar = out_w / out_h
    src_ar = src_w / src_h
    if abs(src_ar - target_ar) < 1e-3:
        return src_w, src_h
    if src_ar > target_ar:
        # source too wide: full height, narrower width
        cw = int(round(src_h * target_ar))
        return min(cw, src_w), src_h
    # source too tall/narrow: full width, shorter height
    ch = int(round(src_w / target_ar))
    return src_w, min(ch, src_h)


def _median(values: list[float]) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    mid = len(s) // 2
    if len(s) % 2:
        return s[mid]
    return (s[mid - 1] + s[mid]) / 2


def reframe(
    source: SourceMedia,
    plan: EditPlan,
    progress: ProgressFn | None = None,
) -> EditPlan:
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    src_w = source.width or plan.out_w
    src_h = source.height or plan.out_h
    cw, ch = _crop_size(src_w, src_h, plan.out_w, plan.out_h)

    # Already correct aspect (or audio-only): centered full-frame crop, no detection.
    if (cw, ch) == (src_w, src_h) or not source.width:
        x = (src_w - cw) // 2
        y = (src_h - ch) // 2
        plan.crop_keyframes = [CropKeyframe(t=0.0, x=x, y=y, w=cw, h=ch)]
        log(f"crop {cw}x{ch}+{x}+{y} (centered; no reframe needed)")
        return plan

    import cv2  # local import: only the video path needs OpenCV

    kind, detector = _make_detector(cv2)
    face_xs: list[float] = []
    face_ys: list[float] = []

    if detector is None:
        log("no face detector available (OpenCV 5 w/o YuNet model) — centered crop")
    else:
        cap = cv2.VideoCapture(source.path)
        try:
            duration = max(0.01, plan.out - plan.in_)
            for i in range(_SAMPLES):
                t = plan.in_ + duration * (i + 0.5) / _SAMPLES
                cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
                ok, frame = cap.read()
                if not ok or frame is None:
                    continue
                center = _detect_center(cv2, kind, detector, frame)
                if center is not None:
                    face_xs.append(center[0])
                    face_ys.append(center[1])
        finally:
            cap.release()

    if face_xs:
        cx, cy = _median(face_xs), _median(face_ys)
        log(f"face ({kind}) found in {len(face_xs)}/{_SAMPLES} samples")
    else:
        cx, cy = src_w / 2, src_h / 2
        if detector is not None:
            log("no face detected — centered crop")

    x = int(round(cx - cw / 2))
    y = int(round(cy - ch / 2))
    x = max(0, min(x, src_w - cw))
    y = max(0, min(y, src_h - ch))
    plan.crop_keyframes = [CropKeyframe(t=0.0, x=x, y=y, w=cw, h=ch)]
    log(f"crop {cw}x{ch}+{x}+{y}")
    return plan
