"""Stage 2: transcribe (local, CPU, faster-whisper).

Produces word-level timings (needed for caption sync and for snapping clip
boundaries to sentences) plus sentence segmentation. Transcription is the most
expensive local step, so the pipeline caches analysis.json and never repeats it
for the same source + model (SPEC Section 6 / Section 10).

Emits "progress NN%" lines as audio is consumed so the UI can show a real
progress bar for the longest stage instead of an indefinite spinner.

Speed:
  * the model loads from the local cache first (no network round trip; a
    flaky connection used to stall loading for minutes) and only downloads
    when it isn't cached yet;
  * all CPU cores are used (split across concurrent jobs);
  * batched inference decodes several VAD chunks at once (2-4x faster on
    CPU), with greedy decoding for the fast tier; falls back to the
    sequential decoder if batching isn't available or fails.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Callable

from ..config import Config
from ..media import extract_audio, load_wav_mono16k
from ..schemas import Analysis, SourceMedia, Word
from ..text import segment_sentences

ProgressFn = Callable[[str], None]

_MODELS: dict[tuple, object] = {}  # loaded once per process (rerenders/translate reuse it)


def cpu_threads() -> int:
    """All cores, shared fairly between concurrently running jobs."""
    env = os.environ.get("REELFORGE_CPU_THREADS")
    if env and env.isdigit() and int(env) > 0:
        return int(env)
    jobs = max(1, int(os.environ.get("MAX_CONCURRENT_JOBS", "1") or 1))
    return max(1, (os.cpu_count() or 4) // jobs)


def load_model(cfg: Config, log: ProgressFn):
    from faster_whisper import WhisperModel

    key = (cfg.whisper_model, cfg.whisper_device, cfg.whisper_compute_type)
    if key in _MODELS:
        return _MODELS[key]
    kwargs = dict(device=cfg.whisper_device, compute_type=cfg.whisper_compute_type, cpu_threads=cpu_threads())

    # Try the requested model, then step down to lighter ones. On a small (2 GB)
    # VPS the "best" model can exhaust RAM; a lighter transcript beats a failed job.
    chain = [cfg.whisper_model] + [m for m in ("small", "base", "tiny") if m != cfg.whisper_model]
    last_err = None
    for name in chain:
        try:
            try:
                model = WhisperModel(name, local_files_only=True, **kwargs)  # cached: no network
            except Exception:  # noqa: BLE001 - not cached yet: download once
                log(f"downloading speech model '{name}' (first run only)...")
                model = WhisperModel(name, **kwargs)
        except Exception as e:  # noqa: BLE001 - out of memory / download failure: try a lighter model
            last_err = e
            log(f"couldn't load speech model '{name}' ({type(e).__name__}); trying a lighter one")
            continue
        if name != cfg.whisper_model:
            log(f"using '{name}' instead of '{cfg.whisper_model}' (not enough memory for the larger model)")
        _MODELS[key] = model
        return model
    raise last_err if last_err else RuntimeError("no speech model could be loaded")


def model_tag(cfg: Config) -> str:
    """Cache key for a transcript: the model, plus the vocabulary when one is set
    (changing the vocabulary re-transcribes; otherwise the cache is reused)."""
    import hashlib

    tag = f"faster-whisper/{cfg.whisper_model}"
    vocab = (cfg.vocabulary or "").strip()
    if vocab:
        tag += "+v" + hashlib.sha1(vocab.lower().encode()).hexdigest()[:8]
    return tag


# What Whisper writes for a video with no speech (music, a crowd, silence). On its own, it is
# not speech: keeping it gave clips titled "you" with "you" as the whole transcript.
PHANTOM = {"you", "thank you", "thanks", "thanks for watching", "thank you for watching", "thank you so much",
           "bye", "bye bye", "music", "applause", "laughter", "oh", "uh", "um", "hmm", "so",
           "please subscribe", "subtitles by the amara org community", "the end"}


def is_phantom(words: list[Word]) -> bool:
    import re
    text = re.sub(r"[^a-z ]", "", " ".join(w.text for w in words).lower()).strip()
    text = re.sub(r"\s+", " ", text)
    return bool(words) and len(words) <= 6 and text in PHANTOM


def tidy_words(words: list[Word]) -> list[Word]:
    """Fix the timing quirks that make captions feel out of sync: a word that
    "lasts" through a long pause (Whisper stretches the last word of a phrase),
    overlapping words, and zero-length words."""
    out: list[Word] = []
    for i, w in enumerate(words):
        letters = sum(ch.isalnum() for ch in w.text) or 1
        longest = min(1.4, 0.25 + 0.085 * letters)          # nobody says one word for 3 seconds
        end = min(w.end, w.start + longest)
        if i + 1 < len(words):
            end = min(end, max(w.start + 0.05, words[i + 1].start))
        start = max(w.start, out[-1].end if out else 0.0)
        if end - start < 0.05:
            end = start + 0.05
        out.append(Word(start=round(start, 3), end=round(end, 3), text=w.text))
    return out


def beam_for(model_name: str) -> int:
    """Greedy for the fast/distilled tiers (big speed-up, tiny accuracy cost,
    which matters most on a small CPU VPS); beam search for the heavier models."""
    name = model_name.lower()
    if "turbo" in name or "distil" in name or name.split(".")[0] in {"tiny", "base"}:
        return 1
    return 3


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
        import faster_whisper
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("faster-whisper is required: pip install faster-whisper") from exc

    audio_path = project_dir / "audio.wav"
    log("extracting audio (16 kHz mono)...")
    extract_audio(source.path, audio_path)
    audio = load_wav_mono16k(audio_path)
    total_s = max(1.0, len(audio) / 16000.0)

    log(f"loading whisper model '{cfg.whisper_model}' ({cfg.whisper_device}/{cfg.whisper_compute_type})...")
    model = load_model(cfg, log)
    beam = beam_for(cfg.whisper_model)
    # A forced language Whisper doesn't support (e.g. some codes we show in the
    # UI) would crash the model; fall back to auto-detect instead.
    forced_lang = cfg.language
    if forced_lang:
        try:
            from faster_whisper.tokenizer import _LANGUAGE_CODES  # type: ignore
            if forced_lang not in _LANGUAGE_CODES:
                log(f"language '{forced_lang}' isn't supported by Whisper; auto-detecting instead")
                forced_lang = None
        except Exception:  # noqa: BLE001 - if we can't check, let the model try
            pass
    common = dict(
        language=forced_lang,
        word_timestamps=True,
        vad_filter=True,
        beam_size=beam,
        condition_on_previous_text=False,  # avoids runaway repetition loops on long audio
    )
    vocab = (cfg.vocabulary or "").strip()
    if vocab:
        common["hotwords"] = vocab[:300]   # bias toward names/brands the user listed

    def run(segments) -> list[Word]:
        out: list[Word] = []
        last_pct = -1
        for seg in segments:  # generator, iterating triggers the actual work
            # music, crowd noise or silence that Whisper "hears" as words (often just "you")
            if (getattr(seg, "no_speech_prob", 0) or 0) > 0.6 and (getattr(seg, "avg_logprob", 0) or 0) < -0.7:
                continue
            for w in (seg.words or []):
                text = (w.word or "").strip()
                if not text or w.end <= w.start:
                    continue
                out.append(Word(start=round(w.start, 3), end=round(w.end, 3), text=text))
            pct = min(99, int(100 * seg.end / total_s))
            if pct >= last_pct + 5:
                last_pct = pct
                log(f"progress {pct}%")
        return out

    log(f"transcribing with {cpu_threads()} CPU threads...")
    words: list[Word] = []
    info = None
    batched = getattr(faster_whisper, "BatchedInferencePipeline", None)
    if batched is not None and os.environ.get("REELFORGE_BATCHED", "1") != "0":
        try:
            pipe = batched(model=model)
            segments, info = pipe.transcribe(audio, batch_size=8, **common)
            words = run(segments)
        except Exception as exc:  # noqa: BLE001 - fall back to the sequential decoder
            log(f"batched decoding unavailable ({str(exc)[:80]}); using the standard decoder")
            words, info = [], None
    if info is None:
        segments, info = model.transcribe(audio, **common)
        words = run(segments)
    words.sort(key=lambda w: w.start)
    words = tidy_words(words)
    if is_phantom(words):
        log(f"no speech: dropping {' '.join(w.text for w in words)!r}, which Whisper hears in music and noise")
        words = []

    sentences = segment_sentences(words)
    language = getattr(info, "language", None) or cfg.language

    log(f"done: {len(words)} words, {len(sentences)} sentences, language={language}")
    return Analysis(
        source=source,
        language=language,
        model=model_tag(cfg),
        words=words,
        sentences=sentences,
    )
