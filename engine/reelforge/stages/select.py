"""Stage 4 — clip selection (candidate generation + heuristic scoring).

Hybrid design (SPEC Section 5):
  Layer A  candidate generation — deterministic, local, no key. Windows grown
           from sentence boundaries within the target duration band, so a clip
           never starts or ends mid-sentence.
  Layer B  scoring — a heuristic score (always) blended with an LLM score (only
           when a key is configured; added in a later step). Final selection is
           a greedy, non-overlapping pick of the top candidates.

This module implements Layer A and the heuristic half of Layer B. The LLM half
plugs into `score_final` without changing anything here.
"""

from __future__ import annotations

from ..config import Config
from ..schemas import (
    ClipCandidate,
    ClipScores,
    HeuristicScore,
    Sentence,
    SpeechSegment,
)

# Words that, when a clip starts or ends on them, signal a mid-thought cut.
_CONTINUATION = {
    "and", "but", "so", "because", "or", "which", "that", "then", "also",
    "however", "although", "though", "while", "since", "as",
}
# Signals of a strong opening line. Single tokens are matched on word
# boundaries (so "how" does NOT match inside "show"); multi-word phrases are
# matched as substrings of the opening text.
_HOOK_WORDS = {"how", "why", "what", "stop", "never", "nobody", "everyone", "imagine"}
_HOOK_PHRASES = (
    "the secret", "most people", "here's", "here is", "this is", "the truth",
    "the problem", "the one thing", "i was", "did you know",
)

# Scoring weights (sum to 1.0).
_W_DURATION = 0.25
_W_SENTENCE = 0.20
_W_DENSITY = 0.20
_W_HOOK = 0.25
_W_BOUNDARY = 0.10

_BOUNDARY_TOL = 0.6  # seconds


def _clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


def _duration_fit(duration: float, min_s: float, max_s: float) -> float:
    ideal_lo = max(min_s, 25.0)
    ideal_hi = min(max_s, 60.0)
    if ideal_lo > ideal_hi:  # narrow band — collapse to its midpoint
        ideal_lo = ideal_hi = (min_s + max_s) / 2
    if ideal_lo <= duration <= ideal_hi:
        return 1.0
    if duration < ideal_lo:
        span = ideal_lo - min_s
        return _clamp(0.4 + 0.6 * ((duration - min_s) / span)) if span > 0 else 1.0
    span = max_s - ideal_hi
    return _clamp(1.0 - 0.8 * ((duration - ideal_hi) / span)) if span > 0 else 1.0


def _sentence_complete(sentences: list[Sentence]) -> float:
    first = sentences[0].text.strip()
    last = sentences[-1].text.strip()
    first_word = first.split()[0].strip(",.?!").lower() if first else ""
    start_ok = 1.0
    if first and first[0].islower():
        start_ok = 0.4
    if first_word in _CONTINUATION:
        start_ok = min(start_ok, 0.3)
    end_ok = 1.0 if last.endswith((".", "?", "!", "…")) else 0.6
    return 0.5 * start_ok + 0.5 * end_ok


def _speech_density(start: float, end: float, speech: list[SpeechSegment]) -> float:
    duration = end - start
    if duration <= 0:
        return 0.0
    if not speech:
        return 0.8  # no VAD signal — assume mostly speech (neutral-positive)
    covered = 0.0
    for seg in speech:
        lo = max(start, seg.start)
        hi = min(end, seg.end)
        if hi > lo:
            covered += hi - lo
    return _clamp(covered / duration)


def _hook(sentences: list[Sentence]) -> float:
    first = sentences[0].text.strip().lower()
    opening = first[:40]
    words = {w.strip(",.?!'\"") for w in first.split()}
    score = 0.1
    if "?" in first:
        score += 0.5
    if any(ch.isdigit() for ch in first):
        score += 0.3
    if words & _HOOK_WORDS or any(p in opening for p in _HOOK_PHRASES):
        score += 0.5
    return _clamp(score)


def _nearest(value: float, points: list[float]) -> float:
    if not points:
        return float("inf")
    return min(abs(value - p) for p in points)


def _boundary(start: float, end: float, speech: list[SpeechSegment], cuts: list[float]) -> float:
    if not speech and not cuts:
        return 0.5  # no signal — neutral
    speech_starts = [s.start for s in speech]
    speech_ends = [s.end for s in speech]
    start_clean = (
        _nearest(start, speech_starts) <= _BOUNDARY_TOL
        or _nearest(start, cuts) <= _BOUNDARY_TOL
    )
    end_clean = (
        _nearest(end, speech_ends) <= _BOUNDARY_TOL
        or _nearest(end, cuts) <= _BOUNDARY_TOL
    )
    return 0.5 * (1.0 if start_clean else 0.3) + 0.5 * (1.0 if end_clean else 0.3)


def _score_window(
    window: list[Sentence],
    min_s: float,
    max_s: float,
    speech: list[SpeechSegment],
    cuts: list[float],
) -> HeuristicScore:
    start, end = window[0].start, window[-1].end
    duration = end - start
    dur = _duration_fit(duration, min_s, max_s)
    sent = _sentence_complete(window)
    dens = _speech_density(start, end, speech)
    hook = _hook(window)
    boundary = _boundary(start, end, speech, cuts)
    total = (
        _W_DURATION * dur
        + _W_SENTENCE * sent
        + _W_DENSITY * dens
        + _W_HOOK * hook
        + _W_BOUNDARY * boundary
    )
    return HeuristicScore(
        duration_fit=round(dur, 3),
        sentence_complete=round(sent, 3),
        speech_density=round(dens, 3),
        hook=round(hook, 3),
        total=round(total, 4),
    )


def generate_candidates(
    sentences: list[Sentence],
    speech: list[SpeechSegment],
    cuts: list[float],
    cfg: Config,
) -> list[ClipCandidate]:
    """All sentence-aligned windows within [min_clip_s, max_clip_s], scored."""
    candidates: list[ClipCandidate] = []
    n = len(sentences)
    for i in range(n):
        for j in range(i, n):
            start = sentences[i].start
            end = sentences[j].end
            duration = end - start
            if duration < cfg.min_clip_s:
                continue
            if duration > cfg.max_clip_s:
                break  # windows only grow; no point extending further
            window = sentences[i : j + 1]
            heuristic = _score_window(window, cfg.min_clip_s, cfg.max_clip_s, speech, cuts)
            text = " ".join(s.text for s in window)
            candidates.append(
                ClipCandidate(
                    id=f"cand_{i:03d}_{j:03d}",
                    start=round(start, 3),
                    end=round(end, 3),
                    duration=round(duration, 3),
                    transcript=text,
                    scores=ClipScores(heuristic=heuristic, llm=None, final=heuristic.total),
                )
            )
    return candidates


def blended_final(cand: ClipCandidate, cfg: Config) -> float:
    """Final score: heuristic alone, or blended with the LLM score when present."""
    h = cand.scores.heuristic.total
    if cand.scores.llm is not None:
        return cfg.heuristic_weight * h + cfg.llm_weight * (cand.scores.llm.total / 100.0)
    return h


def apply_llm_scores(
    candidates: list[ClipCandidate],
    scores_map: dict[str, tuple],
    cfg: Config,
) -> None:
    """Attach LLM scores (where available) and recompute every candidate's final."""
    for c in candidates:
        if c.id in scores_map:
            llm, title = scores_map[c.id]
            c.scores.llm = llm
            if title:
                c.suggested_title = title
        c.scores.final = round(blended_final(c, cfg), 4)


def _overlaps(a: ClipCandidate, b: ClipCandidate, min_gap: float = 1.0) -> bool:
    return a.start < b.end - min_gap and b.start < a.end - min_gap


def select_clips(candidates: list[ClipCandidate], cfg: Config) -> list[ClipCandidate]:
    """Greedy, non-overlapping pick of the top candidates by final score."""
    ranked = sorted(candidates, key=lambda c: c.scores.final, reverse=True)
    chosen: list[ClipCandidate] = []
    for cand in ranked:
        if len(chosen) >= cfg.target_clips:
            break
        if any(_overlaps(cand, picked) for picked in chosen):
            continue
        cand.selected = True
        cand.id = f"clip_{len(chosen) + 1:02d}"
        chosen.append(cand)
    return chosen
