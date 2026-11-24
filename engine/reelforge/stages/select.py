"""Stage 4: clip selection (candidate generation + heuristic scoring).

Hybrid design (SPEC Section 5):
  Layer A  candidate generation: deterministic, local, no key. Windows grown
           from sentence boundaries within the target duration band, so a clip
           never starts or ends mid-sentence.
  Layer B  scoring: a heuristic score (always) blended with an LLM score (when
           a key is configured). Final selection is a greedy, non-overlapping
           pick of the top candidates.

Signals are pre-indexed (sorted arrays + bisect) so scoring a 2-hour transcript
stays fast: each window costs O(log n), not O(segments).
"""

from __future__ import annotations

import re
from bisect import bisect_left, bisect_right
from dataclasses import dataclass, field
from itertools import accumulate

from ..config import Config
from ..schemas import (
    ClipCandidate,
    ClipScores,
    HeuristicScore,
    Sentence,
    SpeechSegment,
)
from ..text import ends_sentence

# Words that, when a clip starts on them, signal a mid-thought cut.
_CONTINUATION = {
    "and", "but", "so", "because", "or", "which", "that", "then", "also",
    "however", "although", "though", "while", "since", "as", "plus", "anyway",
}
# Words that, when a clip ENDS on them, signal the thought continues.
_DANGLING_END = _CONTINUATION | {"the", "a", "an", "of", "to", "with", "for", "is"}
_HOOK_WORDS = {
    "how", "why", "what", "stop", "never", "nobody", "everyone", "imagine",
    "secret", "mistake", "truth", "wrong", "biggest", "worst", "best",
}
# Multi-word openers, matched on word boundaries within the first ~60 chars.
_HOOK_PHRASES = (
    "the secret", "most people", "here's", "here is", "this is why", "the truth",
    "the problem", "the one thing", "i was", "did you know", "you need to",
    "let me tell you", "nobody talks about", "the reason", "i used to",
)
_HOOK_RE = re.compile(r"\b(?:" + "|".join(re.escape(p) for p in _HOOK_PHRASES) + r")\b")
_WORD_RE = re.compile(r"[\w']+")

# Scoring weights (sum to 1.0).
_W_DURATION = 0.25
_W_SENTENCE = 0.20
_W_DENSITY = 0.20
_W_HOOK = 0.25
_W_BOUNDARY = 0.10

_BOUNDARY_TOL = 0.6  # seconds

# LLM tiers: an LLM verdict below this is a rejection, not merely a low score.
LLM_REJECT_BELOW = 40.0


def _clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


@dataclass
class Signals:
    """Speech + scene signals, indexed for O(log n) window queries."""

    seg_starts: list[float] = field(default_factory=list)
    seg_ends: list[float] = field(default_factory=list)
    cum: list[float] = field(default_factory=list)  # cumulative speech seconds
    sorted_starts: list[float] = field(default_factory=list)
    sorted_ends: list[float] = field(default_factory=list)
    cuts: list[float] = field(default_factory=list)

    @classmethod
    def build(cls, speech: list[SpeechSegment], cuts: list[float]) -> "Signals":
        segs = sorted((s for s in speech if s.end > s.start), key=lambda s: s.start)
        # Merge overlaps so coverage math is exact.
        merged: list[list[float]] = []
        for s in segs:
            if merged and s.start <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], s.end)
            else:
                merged.append([s.start, s.end])
        starts = [m[0] for m in merged]
        ends = [m[1] for m in merged]
        cum = [0.0, *accumulate(e - s for s, e in merged)]
        return cls(
            seg_starts=starts,
            seg_ends=ends,
            cum=cum,
            sorted_starts=sorted(s.start for s in segs),
            sorted_ends=sorted(s.end for s in segs),
            cuts=sorted(cuts),
        )

    @property
    def has_speech(self) -> bool:
        return bool(self.seg_starts)

    def speech_covered(self, start: float, end: float) -> float:
        """Seconds of speech inside [start, end]."""
        if not self.seg_starts or end <= start:
            return 0.0
        i = bisect_right(self.seg_ends, start)        # first segment ending after start
        j = bisect_left(self.seg_starts, end)         # first segment starting at/after end
        if i >= j:
            return 0.0
        total = self.cum[j] - self.cum[i]
        total -= max(0.0, start - self.seg_starts[i])  # trim head of first segment
        total -= max(0.0, self.seg_ends[j - 1] - end)  # trim tail of last segment
        return max(0.0, total)


def _nearest(value: float, points: list[float]) -> float:
    if not points:
        return float("inf")
    i = bisect_left(points, value)
    best = float("inf")
    if i < len(points):
        best = abs(points[i] - value)
    if i > 0:
        best = min(best, abs(value - points[i - 1]))
    return best


def _duration_fit(duration: float, min_s: float, max_s: float) -> float:
    ideal_lo = max(min_s, 25.0)
    ideal_hi = min(max_s, 60.0)
    if ideal_lo > ideal_hi:  # narrow band, collapse to its midpoint
        ideal_lo = ideal_hi = (min_s + max_s) / 2
    if ideal_lo <= duration <= ideal_hi:
        return 1.0
    if duration < ideal_lo:
        span = ideal_lo - min_s
        return _clamp(0.4 + 0.6 * ((duration - min_s) / span)) if span > 0 else 1.0
    span = max_s - ideal_hi
    return _clamp(1.0 - 0.8 * ((duration - ideal_hi) / span)) if span > 0 else 1.0


def _first_word(text: str) -> str:
    m = _WORD_RE.search(text.lower())
    return m.group(0) if m else ""


def _last_word(text: str) -> str:
    found = _WORD_RE.findall(text.lower())
    return found[-1] if found else ""


def _sentence_complete(sentences: list[Sentence]) -> float:
    first = sentences[0].text.strip()
    last = sentences[-1].text.strip()
    start_ok = 1.0
    if first and first[0].isalpha() and first[0].islower():
        start_ok = 0.4
    if _first_word(first) in _CONTINUATION:
        start_ok = min(start_ok, 0.3)
    end_ok = 1.0 if ends_sentence(last) else 0.6
    if _last_word(last) in _DANGLING_END and not ends_sentence(last):
        end_ok = 0.3
    return 0.5 * start_ok + 0.5 * end_ok


def _speech_density(start: float, end: float, sig: Signals) -> float:
    duration = end - start
    if duration <= 0:
        return 0.0
    if not sig.has_speech:
        return 0.8  # no VAD signal, assume mostly speech (neutral-positive)
    return _clamp(sig.speech_covered(start, end) / duration)


def _hook(sentences: list[Sentence]) -> float:
    first = sentences[0].text.strip().lower()
    opening = first[:60]
    words = set(_WORD_RE.findall(first))
    score = 0.1
    if "?" in first:
        score += 0.5
    if any(ch.isdigit() for ch in first):
        score += 0.3
    if words & _HOOK_WORDS or _HOOK_RE.search(opening):
        score += 0.5
    if len(first) > 220:  # a rambling first sentence is a weak hook
        score -= 0.2
    return _clamp(score)


def _boundary(start: float, end: float, sig: Signals) -> float:
    if not sig.has_speech and not sig.cuts:
        return 0.5  # no signal, neutral
    start_clean = (
        _nearest(start, sig.sorted_starts) <= _BOUNDARY_TOL
        or _nearest(start, sig.cuts) <= _BOUNDARY_TOL
    )
    end_clean = (
        _nearest(end, sig.sorted_ends) <= _BOUNDARY_TOL
        or _nearest(end, sig.cuts) <= _BOUNDARY_TOL
    )
    return 0.5 * (1.0 if start_clean else 0.3) + 0.5 * (1.0 if end_clean else 0.3)


def score_window(
    window: list[Sentence],
    min_s: float,
    max_s: float,
    sig: Signals,
) -> HeuristicScore:
    start, end = window[0].start, window[-1].end
    dur = _duration_fit(end - start, min_s, max_s)
    sent = _sentence_complete(window)
    dens = _speech_density(start, end, sig)
    hook = _hook(window)
    boundary = _boundary(start, end, sig)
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
        boundary=round(boundary, 3),
        total=round(total, 4),
    )


def generate_candidates(
    sentences: list[Sentence],
    speech: list[SpeechSegment],
    cuts: list[float],
    cfg: Config,
) -> list[ClipCandidate]:
    """All sentence-aligned windows within [min_clip_s, max_clip_s], scored."""
    sig = Signals.build(speech, cuts)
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
            heuristic = score_window(window, cfg.min_clip_s, cfg.max_clip_s, sig)
            candidates.append(
                ClipCandidate(
                    id=f"cand_{i:04d}_{j:04d}",
                    start=round(start, 3),
                    end=round(end, 3),
                    duration=round(duration, 3),
                    transcript=" ".join(s.text for s in window),
                    scores=ClipScores(heuristic=heuristic, llm=None, final=heuristic.total),
                )
            )
    return candidates


def _iou(a: ClipCandidate, b: ClipCandidate) -> float:
    inter = max(0.0, min(a.end, b.end) - max(a.start, b.start))
    union = max(a.end, b.end) - min(a.start, b.start)
    return inter / union if union > 0 else 0.0


def shortlist_for_llm(
    candidates: list[ClipCandidate], k: int, max_iou: float = 0.55
) -> list[ClipCandidate]:
    """Diverse top-K by heuristic (non-max suppression on time overlap).

    Without this, the top-K by raw score is ~K near-identical windows around the
    single best moment, and the LLM never sees the rest of the video.
    """
    ranked = sorted(candidates, key=lambda c: c.scores.heuristic.total, reverse=True)
    picked: list[ClipCandidate] = []
    for c in ranked:
        if len(picked) >= k:
            break
        if all(_iou(c, p) <= max_iou for p in picked):
            picked.append(c)
    return picked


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
            llm, meta = scores_map[c.id]
            c.scores.llm = llm
            if meta.get("title"):
                c.suggested_title = meta["title"]
            if meta.get("description"):
                c.description = meta["description"]
            if meta.get("hashtags"):
                c.hashtags = meta["hashtags"]
        c.scores.final = round(blended_final(c, cfg), 4)


def _tier(c: ClipCandidate, llm_used: bool) -> int:
    """Rank tier. When the LLM ran, its judgement dominates: approved clips
    first, unjudged next, explicit rejections last. Blended and raw-heuristic
    scores are on different scales, so comparing them directly would let an
    unjudged window outrank one the LLM looked at and disliked."""
    if not llm_used:
        return 1
    if c.scores.llm is None:
        return 1
    if c.scores.llm.total < LLM_REJECT_BELOW or not c.scores.llm.standalone:
        return 0
    return 2


def _overlaps(a: ClipCandidate, b: ClipCandidate, min_gap: float = 1.0) -> bool:
    return a.start < b.end - min_gap and b.start < a.end - min_gap


def select_clips(candidates: list[ClipCandidate], cfg: Config) -> list[ClipCandidate]:
    """Greedy, non-overlapping pick of the top candidates by (tier, final score)."""
    llm_used = any(c.scores.llm is not None for c in candidates)
    ranked = sorted(
        candidates, key=lambda c: (_tier(c, llm_used), c.scores.final), reverse=True
    )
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
