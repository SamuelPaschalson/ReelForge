"""Visual moments: clips from videos with little talking (sports, action, vlogs, music).

Speech-based selection finds nothing in a match or a stunt video, so here a per-second
"excitement" curve is built from signals we already have, with no AI and no extra
decoding of the video:

  * loudness      how loud each second is compared with the whole video
  * surge         a sudden jump over the last ~10 s (crowd roar, impact, music drop)
  * cut rate      how fast the shots change around that second (edited highlights)

Clips are built around the peaks: about two thirds build-up before the peak and the
payoff after it, starting and ending on a shot change when one is close, and never
ending in the middle of a word.
"""
from __future__ import annotations

import wave
from bisect import bisect_left, bisect_right
from pathlib import Path

import numpy as np

from ..config import Config
from ..schemas import ClipCandidate, ClipScores, HeuristicScore

LOW_SPEECH_SHARE = 0.35   # below this share of talking, visual moments compete for every slot
SURGE_WINDOW_S = 10
CUT_WINDOW_S = 3
BUILD_UP = 0.65           # share of the clip before the peak
MIN_PEAK_Z = 0.6          # peaks weaker than this (in standard deviations) are not moments
SNAP_S = 2.0


def loudness_per_second(audio_wav: str | Path, duration: float) -> np.ndarray:
    """RMS level in dB for each second of the mono 16 kHz project audio."""
    n = max(1, int(duration))
    out = np.full(n, np.nan, dtype=np.float32)
    try:
        with wave.open(str(audio_wav)) as w:
            sr = w.getframerate()
            for i in range(n):
                frames = w.readframes(sr)
                if not frames:
                    break
                x = np.frombuffer(frames, np.int16)[::4].astype(np.float32)
                out[i] = 20 * np.log10(max(1.0, float(np.sqrt(np.mean(x * x))))) if x.size else np.nan
    except (OSError, wave.Error, EOFError):
        return out
    return out


def _z(x: np.ndarray) -> np.ndarray:
    ok = np.isfinite(x)
    if ok.sum() < 3:
        return np.zeros_like(x)
    m, s = float(np.mean(x[ok])), float(np.std(x[ok]))
    z = (x - m) / (s if s > 1e-6 else 1.0)
    z[~ok] = 0.0
    return z


def excitement(loud: np.ndarray, cuts: list[float]) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Per-second excitement score (z units) and its parts, for the reasons shown on a clip."""
    n = len(loud)
    lz = _z(loud)
    filled = np.where(np.isfinite(loud), loud, np.nanmedian(loud) if np.isfinite(loud).any() else 0.0)
    base = np.array([np.median(filled[max(0, i - SURGE_WINDOW_S):i]) if i else filled[0] for i in range(n)])
    surge = _z(np.clip(filled - base, 0, None))
    cs = sorted(cuts)
    rate = np.array([(bisect_right(cs, i + CUT_WINDOW_S) - bisect_left(cs, i - CUT_WINDOW_S)) / (2 * CUT_WINDOW_S)
                     for i in range(n)], dtype=np.float32)
    rz = _z(rate)
    score = 0.4 * lz + 0.35 * surge + 0.25 * rz
    k = np.ones(3) / 3
    score = np.convolve(score, k, mode="same")
    return score, {"loud": lz, "surge": surge, "cuts": rz}


def speech_share(speech: list, duration: float) -> float:
    if duration <= 0:
        return 0.0
    return min(1.0, sum(max(0.0, s.end - s.start) for s in speech) / duration)


def _snap(t: float, cuts: list[float], lo: float, hi: float) -> float:
    i = bisect_left(cuts, t)
    near = [c for c in cuts[max(0, i - 2):i + 2] if abs(c - t) <= SNAP_S and lo <= c <= hi]
    return min(near, key=lambda c: abs(c - t)) if near else t


def _why(parts: dict[str, np.ndarray], a: int, b: int) -> str:
    seg = {k: float(np.max(v[a:b])) if b > a else 0.0 for k, v in parts.items()}
    bits = []
    if seg["surge"] >= 1.0:
        bits.append("a sudden burst of sound (a crowd, an impact or a drop)")
    if seg["cuts"] >= 1.0:
        bits.append("fast cutting, the way highlights are edited")
    if seg["loud"] >= 1.0 and len(bits) < 2:
        bits.append("one of the loudest, most intense stretches")
    return " and ".join(bits[:2]) or "the most action in this part of the video"


def visual_candidates(audio_wav: str | Path, duration: float, cuts: list[float], words: list,
                      taken: list[ClipCandidate], need: int, cfg: Config, next_no: int) -> list[ClipCandidate]:
    """Up to `need` clips around the strongest peaks that don't overlap `taken`."""
    if need <= 0 or duration < 8:
        return []
    loud = loudness_per_second(audio_wav, duration)
    if not np.isfinite(loud).any():
        return []
    score, parts = excitement(loud, cuts)
    cs = sorted(cuts)
    length = max(cfg.min_clip_s, min(cfg.max_clip_s, 30.0 if cfg.length_auto else (cfg.min_clip_s + cfg.max_clip_s) / 2))
    length = min(length, duration)
    busy = [(c.start, c.end) for c in taken]
    order = np.argsort(-score)
    out: list[ClipCandidate] = []
    for p in order:
        if len(out) >= need or score[p] < MIN_PEAK_Z:
            break
        peak = float(p) + 0.5
        s = max(0.0, peak - BUILD_UP * length)
        e = min(duration, s + length)
        s = max(0.0, e - length)
        s = _snap(s, cs, 0.0, peak - 3)
        e = _snap(e, cs, peak + 2, duration)
        # don't stop in the middle of a word (commentary, a shout)
        for w in words:
            if w.start < e < w.end and w.end - e < 3:
                e = min(duration, w.end + 0.2)
                break
        if e - s < max(6.0, cfg.min_clip_s * 0.8):
            continue
        if any(s < b + 1.0 and a < e + 1.0 for a, b in busy):
            continue
        busy.append((s, e))
        z = float(score[p])
        final = round(min(0.88, 0.45 + 0.12 * z), 3)
        text = " ".join(w.text.strip() for w in words if w.end > s and w.start < e).strip()
        out.append(ClipCandidate(
            id=f"clip_{next_no + len(out):02d}", start=round(s, 3), end=round(e, 3), duration=round(e - s, 3),
            transcript=text, selected=True, visual=_why(parts, int(s), int(e)),
            scores=ClipScores(heuristic=HeuristicScore(duration_fit=1.0, total=round(final, 3)), final=final),
        ))
    return sorted(out, key=lambda c: c.start)
