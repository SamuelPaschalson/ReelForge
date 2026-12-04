"""Stage 3: analyze.

Two signals that help pick clean clip boundaries:
  * speech segments : Silero VAD (via faster-whisper's bundled ONNX model +
                       onnxruntime; no Torch, no extra dependency).
  * scene cuts       : PySceneDetect, for VIDEO sources only. Skipped (and
                       degraded gracefully) for audio-only inputs or if the
                       library is unavailable.

Both are enhancers: selection works from sentence boundaries alone, and uses
these to prefer windows that start/end on silence or a scene change.
"""

from __future__ import annotations

from pathlib import Path
from typing import Callable

from ..config import Config
from ..media import WHISPER_SAMPLE_RATE, load_wav_mono16k
from ..schemas import SpeechSegment

ProgressFn = Callable[[str], None]


def detect_speech_segments(audio_wav: Path) -> list[SpeechSegment]:
    """Silero VAD speech timestamps (seconds), via faster-whisper's ONNX model."""
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    audio = load_wav_mono16k(audio_wav)
    raw = get_speech_timestamps(
        audio,
        vad_options=VadOptions(min_silence_duration_ms=500, speech_pad_ms=200),
        sampling_rate=WHISPER_SAMPLE_RATE,
    )
    segments: list[SpeechSegment] = []
    for chunk in raw:
        start = chunk["start"] / WHISPER_SAMPLE_RATE
        end = chunk["end"] / WHISPER_SAMPLE_RATE
        if end > start:
            segments.append(SpeechSegment(start=round(start, 3), end=round(end, 3)))
    return segments


def detect_scene_cuts(video_path: str, progress: ProgressFn | None = None) -> list[float]:
    """Scene-change timestamps (seconds) via PySceneDetect. Empty list if the
    library is missing or detection fails: never fatal."""
    try:
        from scenedetect import ContentDetector, SceneManager, open_video
    except ImportError:
        if progress:
            progress("scenedetect not installed, skipping scene cuts")
        return []
    try:
        video = open_video(video_path)
        sm = SceneManager()
        sm.auto_downscale = True
        sm.add_detector(ContentDetector())
        # Look at about 8 frames a second (every 3rd frame at 24 fps, 4th at 30): about
        # 3x faster, and cuts land within ~0.1 s, plenty for clip boundaries and framing.
        dur = video.duration.get_seconds() if video.duration is not None else 0.0
        fps = float(video.frame_rate or 30)
        skip = max(0, round(fps / 8) - 1) if dur > 60 else 0
        sm.detect_scenes(video, frame_skip=skip)
        scenes = sm.get_scene_list()
    except Exception as exc:  # noqa: BLE001 - detection is best-effort
        if progress:
            progress(f"scene detection failed ({exc}); continuing without scene cuts")
        return []
    cuts: list[float] = []
    for start, _end in scenes:
        cuts.append(round(float(getattr(start, "seconds", None) or start.get_seconds()), 3))
    return cuts


def analyze(
    source_path: str,
    audio_wav: Path,
    has_video: bool,
    cfg: Config,
    progress: ProgressFn | None = None,
) -> tuple[list[SpeechSegment], list[float]]:
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    log("detecting speech segments (Silero VAD)...")
    speech = detect_speech_segments(audio_wav)
    log(f"found {len(speech)} speech segments")

    cuts: list[float] = []
    if has_video:
        log("detecting scene cuts (PySceneDetect)...")
        cuts = detect_scene_cuts(source_path, progress=log)
        log(f"found {len(cuts)} scene cuts")
    else:
        log("audio-only source, skipping scene detection")

    return speech, cuts
