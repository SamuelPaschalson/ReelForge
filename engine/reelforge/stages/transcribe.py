"""Stage 2 — transcribe (local, CPU, faster-whisper).

Produces word-level timings (needed for caption sync and for snapping clip
boundaries to sentences) plus sentence segmentation. Transcription is the most
expensive local step, so the pipeline caches analysis.json and never repeats it
for the same source (SPEC Section 6 / Section 10).
"""

from __future__ import annotations

from pathlib import Path
from typing import Callable

from ..config import Config
from ..media import extract_audio, load_wav_mono16k
from ..schemas import Analysis, SourceMedia, Word
from ..text import segment_sentences

ProgressFn = Callable[[str], None]


def transcribe(
    source: SourceMedia,
    project_dir: Path,
    cfg: Config,
    progress: ProgressFn | None = None,
) -> Analysis:
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    if not source.has_audio:
        raise ValueError("Source has no audio stream; cannot transcribe.")

    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError(
            "faster-whisper is required. Install with: pip install faster-whisper"
        ) from exc

    audio_path = project_dir / "audio.wav"
    log("extracting audio (16 kHz mono)...")
    extract_audio(source.path, audio_path)
    audio = load_wav_mono16k(audio_path)

    log(f"loading whisper model '{cfg.whisper_model}' ({cfg.whisper_device}/{cfg.whisper_compute_type})...")
    model = WhisperModel(
        cfg.whisper_model,
        device=cfg.whisper_device,
        compute_type=cfg.whisper_compute_type,
    )

    log("transcribing (this is CPU-bound; expect a few minutes for long audio)...")
    segments, info = model.transcribe(
        audio,
        language=cfg.language,
        word_timestamps=True,
        vad_filter=True,
    )

    words: list[Word] = []
    for seg in segments:  # generator — iterating triggers the actual work
        for w in (seg.words or []):
            text = (w.word or "").strip()
            if not text:
                continue
            words.append(Word(start=round(w.start, 3), end=round(w.end, 3), text=text))

    sentences = segment_sentences(words)
    language = getattr(info, "language", None) or cfg.language

    log(f"done: {len(words)} words, {len(sentences)} sentences, language={language}")
    return Analysis(
        source=source,
        language=language,
        model=f"faster-whisper/{cfg.whisper_model}",
        words=words,
        sentences=sentences,
    )
