"""FFmpeg / ffprobe helpers: binary resolution, probing, audio extraction.

Resolution order for the binaries:
  1. explicit env var (REELFORGE_FFMPEG / REELFORGE_FFPROBE)
  2. PATH (shutil.which)
  3. Windows WinGet install location (Gyan.FFmpeg), so a fresh `winget install`
     works without the user restarting their shell to pick up PATH.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import wave
from functools import lru_cache
from pathlib import Path

from .schemas import SourceMedia

WHISPER_SAMPLE_RATE = 16000


class FFmpegNotFound(RuntimeError):
    pass


def _winget_candidates(exe: str) -> list[Path]:
    local = os.environ.get("LOCALAPPDATA")
    if not local:
        return []
    base = Path(local) / "Microsoft" / "WinGet" / "Packages"
    if not base.exists():
        return []
    # e.g. .../Gyan.FFmpeg_*/ffmpeg-*-full_build/bin/ffmpeg.exe
    return sorted(base.glob(f"Gyan.FFmpeg*/**/bin/{exe}.exe"), reverse=True)


@lru_cache(maxsize=4)
def _resolve(exe: str, env_var: str) -> str:
    explicit = os.environ.get(env_var)
    if explicit and Path(explicit).exists():
        return explicit
    found = shutil.which(exe)
    if found:
        return found
    for cand in _winget_candidates(exe):
        if cand.exists():
            return str(cand)
    raise FFmpegNotFound(
        f"Could not find '{exe}'. Install FFmpeg (winget install Gyan.FFmpeg) "
        f"and ensure it is on PATH, or set {env_var}."
    )


def ffmpeg_bin() -> str:
    return _resolve("ffmpeg", "REELFORGE_FFMPEG")


def ffprobe_bin() -> str:
    return _resolve("ffprobe", "REELFORGE_FFPROBE")


def _run(cmd: list[str]) -> subprocess.CompletedProcess:
    # Explicit UTF-8: on Windows the default codepage (cp1252) crashes with
    # UnicodeDecodeError when FFmpeg prints non-ASCII filenames or metadata.
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")


def probe(path: str | Path) -> SourceMedia:
    """Read media metadata via ffprobe into a SourceMedia (duration, dims, fps, audio)."""
    path = str(path)
    cmd = [
        ffprobe_bin(), "-v", "error",
        "-print_format", "json",
        "-show_format", "-show_streams", path,
    ]
    proc = _run(cmd)
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed for {path}: {proc.stderr.strip()}")
    data = json.loads(proc.stdout or "{}")

    duration = 0.0
    try:
        duration = float(data.get("format", {}).get("duration", 0.0))
    except (TypeError, ValueError):
        duration = 0.0

    width = height = None
    fps = None
    has_audio = False
    for stream in data.get("streams", []):
        codec_type = stream.get("codec_type")
        if codec_type == "video" and width is None:
            width = stream.get("width")
            height = stream.get("height")
            fps = _parse_fps(stream.get("avg_frame_rate") or stream.get("r_frame_rate"))
            if not duration:
                duration = _safe_float(stream.get("duration"), 0.0)
        elif codec_type == "audio":
            has_audio = True

    return SourceMedia(
        path=path,
        duration=duration,
        width=width,
        height=height,
        fps=fps,
        has_audio=has_audio,
    )


def extract_audio(src: str | Path, dst_wav: str | Path) -> Path:
    """Extract mono 16 kHz PCM WAV: the format faster-whisper expects."""
    dst_wav = Path(dst_wav)
    dst_wav.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg_bin(), "-y", "-i", str(src),
        "-vn", "-ac", "1", "-ar", "16000",
        "-c:a", "pcm_s16le", str(dst_wav),
    ]
    proc = _run(cmd)
    if proc.returncode != 0:
        raise RuntimeError(f"audio extraction failed: {proc.stderr.strip()[-800:]}")
    return dst_wav


def load_wav_mono16k(path: str | Path):
    """Read a 16 kHz mono PCM16 WAV into a float32 [-1, 1] ndarray.

    We decode the WAV ourselves (stdlib `wave` + numpy) and pass the array to
    faster-whisper / Silero VAD directly, avoiding faster-whisper's internal
    PyAV decode which breaks across `av` versions (`metadata_errors` removed).
    """
    import numpy as np

    with wave.open(str(path), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        frames = wf.readframes(wf.getnframes())

    if sampwidth != 2:
        raise RuntimeError(f"expected 16-bit PCM WAV, got sampwidth={sampwidth}")
    audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:  # safety: downmix if extraction ever yields >1 channel
        audio = audio.reshape(-1, channels).mean(axis=1)
    if framerate != WHISPER_SAMPLE_RATE:
        raise RuntimeError(f"expected {WHISPER_SAMPLE_RATE} Hz WAV, got {framerate}")
    return audio


def extract_poster(video_path: str | Path, out_jpg: str | Path, at: float = 1.0) -> Path | None:
    """Extract a single poster frame as JPEG (for clip thumbnails). Best-effort."""
    out_jpg = Path(out_jpg)
    out_jpg.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg_bin(), "-y", "-v", "error", "-ss", f"{at:.3f}", "-i", str(video_path),
        "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", str(out_jpg),
    ]
    proc = _run(cmd)
    return out_jpg if proc.returncode == 0 and out_jpg.exists() else None


def _parse_fps(rate: str | None) -> float | None:
    if not rate or rate == "0/0":
        return None
    try:
        if "/" in rate:
            num, den = rate.split("/")
            den_f = float(den)
            return round(float(num) / den_f, 3) if den_f else None
        return float(rate)
    except (ValueError, ZeroDivisionError):
        return None


def _safe_float(value, default: float) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def word_loudness(src: str | Path, start: float, end: float,
                  spans: list[tuple[float, float]]) -> list[float]:
    """RMS level (dB) of the audio under each (start, end) span, in clip time.

    Decodes only [start, end] of the source as 8 kHz mono, which is cheap
    (a minute of audio is under 1 MB). Returns [] if decoding fails.
    """
    import numpy as np

    sr = 8000
    cmd = [ffmpeg_bin(), "-v", "error", "-ss", f"{max(0.0, start):.3f}", "-t", f"{max(0.05, end - start):.3f}",
           "-i", str(src), "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"]
    proc = subprocess.run(cmd, capture_output=True)
    if proc.returncode != 0 or not proc.stdout:
        return []
    audio = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0
    out = []
    for s, e in spans:
        a, b = int(max(0.0, s) * sr), int(max(s + 0.05, e) * sr)
        seg = audio[a:b]
        rms = float(np.sqrt(np.mean(seg * seg))) if seg.size else 0.0
        out.append(20 * np.log10(max(rms, 1e-5)))
    return out
