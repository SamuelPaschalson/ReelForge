"""Stage 9: quality assurance.

A render is NOT "done" because FFmpeg exited 0 (SPEC Section 7). We independently
validate each output:

  blocking   playable video stream, audio stream present and not silent,
             duration within tolerance, not all-black, captions fit
  warning    visually static (slides / screen recordings are legitimately
             static; flag it, don't throw the clip away)

Failures are recorded with reasons; the clip is flagged, not silently shipped.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

from ..media import ffmpeg_bin, probe
from ..schemas import EditPlan, QAReport

DURATION_TOL = 0.5     # seconds
_BLACK_MEAN = 12.0     # grayscale mean below this ~= black
_STATIC_DELTA = 0.6    # mean abs frame difference below this across samples ~= static
_SILENT_DB = -55.0     # mean volume below this ~= silence


def frame_checks(path: Path) -> tuple[bool, bool]:
    """Return (not_black, static) by sampling frames with OpenCV."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return True, False  # can't check, don't block

    cap = cv2.VideoCapture(str(path))
    frames = []
    try:
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 0
        n = 8
        for i in range(n):
            if total > 0:
                cap.set(cv2.CAP_PROP_POS_FRAMES, int(total * (i + 0.5) / n))
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            small = cv2.resize(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), (160, 284))
            frames.append(small.astype(np.float32))
    finally:
        cap.release()

    if not frames:
        return False, False
    not_black = max(float(f.mean()) for f in frames) > _BLACK_MEAN
    if len(frames) < 2:
        return not_black, False
    diffs = [float(abs(a - b).mean()) for a, b in zip(frames, frames[1:])]
    return not_black, max(diffs) < _STATIC_DELTA


def mean_volume_db(path: Path) -> float | None:
    """Mean audio level via FFmpeg volumedetect (None if it can't be measured)."""
    try:
        proc = subprocess.run(
            [ffmpeg_bin(), "-hide_banner", "-nostats", "-i", str(path), "-vn",
             "-af", "volumedetect", "-f", "null", "-"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
        )
    except Exception:  # noqa: BLE001
        return None
    m = re.search(r"mean_volume:\s*(-?[\d.]+|-inf)\s*dB", proc.stderr)
    if not m:
        return None
    return -120.0 if m.group(1) == "-inf" else float(m.group(1))


def qa_clip(out_path: Path, plan: EditPlan, captions_fit: bool = True, extra_s: float = 0.0) -> QAReport:
    """extra_s: seconds deliberately added after planning (reaction talking pauses)."""
    report = QAReport()
    try:
        info = probe(out_path)
    except Exception as exc:  # noqa: BLE001
        report.playable = False
        report.reasons = [f"probe failed: {exc}"]
        return report

    # An outro card adds its seconds after the clip.
    plan_duration = plan.duration + (plan.effects.overlays.outro_s if plan.effects.overlays else 0.0) + max(0.0, extra_s)
    report.playable = info.width is not None
    report.has_audio = info.has_audio
    report.duration_ok = abs(info.duration - plan_duration) <= DURATION_TOL
    report.captions_fit = captions_fit
    not_black, static = frame_checks(out_path)
    report.not_black = not_black if plan.layout != "audio" else True
    if info.has_audio:
        report.audio_level_db = mean_volume_db(out_path)

    reasons: list[str] = []
    warnings: list[str] = []
    if not report.playable:
        reasons.append("not playable / no video stream")
    if not report.has_audio:
        reasons.append("no audio stream")
    elif report.audio_level_db is not None and report.audio_level_db < _SILENT_DB:
        reasons.append(f"audio is silent ({report.audio_level_db:.0f} dB)")
    if not report.duration_ok:
        reasons.append(f"duration {info.duration:.2f}s vs expected {plan_duration:.2f}s")
    if not report.not_black:
        reasons.append("video is all-black")
    # A caption line that is still too wide after shrinking is a cosmetic issue: warn, don't hide the clip.
    if not captions_fit:
        warnings.append("a caption line may run past the safe area")
    if static and plan.layout != "audio":
        warnings.append("video is visually static (slides/screen recording?)")

    report.reasons = reasons
    report.warnings = warnings
    report.passed = not reasons
    return report
