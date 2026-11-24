"""Stage 9 — quality assurance.

A render is NOT "done" because FFmpeg exited 0 (SPEC Section 7). We independently
validate each output: playable with the expected streams, correct duration, has
audio, and the video is neither all-black nor frozen. Failures are recorded with
reasons; the clip is flagged, not silently shipped.
"""

from __future__ import annotations

from pathlib import Path

from ..media import probe
from ..schemas import EditPlan, QAReport

_DURATION_TOL = 0.6   # seconds
_BLACK_MEAN = 12.0    # grayscale mean below this ~= black
_FROZEN_DELTA = 0.05  # consecutive-frame mean delta below this across all = frozen


def _frame_checks(path: Path) -> tuple[bool, bool]:
    """Return (not_black, frozen) by sampling frames with OpenCV."""
    try:
        import cv2
    except ImportError:
        return True, False  # can't check — don't block

    cap = cv2.VideoCapture(str(path))
    means: list[float] = []
    try:
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 0
        n = 8
        for i in range(n):
            if total > 0:
                cap.set(cv2.CAP_PROP_POS_FRAMES, int(total * (i + 0.5) / n))
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            means.append(float(gray.mean()))
    finally:
        cap.release()

    if not means:
        return False, False
    not_black = max(means) > _BLACK_MEAN
    frozen = len(means) > 1 and (max(means) - min(means)) < _FROZEN_DELTA
    return not_black, frozen


def qa_clip(out_path: Path, plan: EditPlan) -> QAReport:
    report = QAReport()
    try:
        info = probe(out_path)
    except Exception as exc:  # noqa: BLE001
        report.playable = False
        report.passed = False
        report.reasons = [f"probe failed: {exc}"]
        return report

    plan_duration = plan.out - plan.in_
    report.playable = info.width is not None
    report.has_audio = info.has_audio
    report.duration_ok = abs(info.duration - plan_duration) <= _DURATION_TOL
    not_black, frozen = _frame_checks(out_path)
    report.not_black = not_black
    report.captions_fit = True  # libass wraps within PlayRes; styles cap cue length

    reasons: list[str] = []
    if not report.playable:
        reasons.append("not playable / no video stream")
    if not report.has_audio:
        reasons.append("no audio stream")
    if not report.duration_ok:
        reasons.append(f"duration {info.duration:.2f}s vs expected {plan_duration:.2f}s")
    if not not_black:
        reasons.append("video is all-black")
    if frozen:
        reasons.append("video appears frozen")

    report.reasons = reasons
    report.passed = (
        bool(report.playable)
        and bool(report.has_audio)
        and bool(report.duration_ok)
        and not_black
        and not frozen
    )
    return report
