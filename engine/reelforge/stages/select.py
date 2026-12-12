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


def clean_starts(sentences: list[Sentence]) -> list[bool]:
    """Which "sentences" really start one. Our sentences also split at long pauses and a
    length cap, so some begin mid-thought ("of hesitation, the ..."). A clean start
    follows a sentence end or a clear pause and doesn't open on a continuation word.
    If the transcript has almost no punctuation (some languages), pauses decide alone,
    and if that still leaves too few starts, every sentence is allowed."""
    n = len(sentences)
    if not n:
        return []
    punct = sum(1 for x in sentences if ends_sentence(x.text)) >= max(2, n // 5)
    out = []
    for i, cur in enumerate(sentences):
        if i == 0:
            out.append(True)
            continue
        prev = sentences[i - 1]
        gap = cur.start - prev.end
        first = cur.text.strip()
        ok = (ends_sentence(prev.text) or gap >= 1.0) if punct else gap >= 0.5
        if first[:1].isalpha() and first[:1].islower() and punct and gap < 1.0:
            ok = False
        if _first_word(first) in _CONTINUATION and gap < 1.0:
            ok = False
        out.append(ok)
    if sum(out) < max(3, n // 8):
        return [True] * n
    return out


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
    starts = clean_starts(sentences)
    for i in range(n):
        for j in range(i, n):
            start = sentences[i].start
            end = sentences[j].end
            duration = end - start
            if duration < cfg.min_clip_s:
                continue
            if duration > cfg.max_clip_s:
                break  # windows only grow; no point extending further
            if not starts[i]:
                break  # a clip never opens mid-sentence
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


def _greedy(ranked: list[ClipCandidate], target: int, max_len: float) -> list[ClipCandidate]:
    chosen: list[ClipCandidate] = []
    for cand in ranked:
        if len(chosen) >= target:
            break
        if cand.duration > max_len + 1e-6:
            continue
        if any(_overlaps(cand, picked) for picked in chosen):
            continue
        chosen.append(cand)
    return chosen


def select_clips(candidates: list[ClipCandidate], cfg: Config) -> list[ClipCandidate]:
    """Non-overlapping pick of the best candidates by (tier, final score).

    A plain greedy pick favours long windows that use up the timeline, so a
    short video can yield far fewer clips than requested. We therefore try
    progressively shorter length caps and keep the pass that reaches the
    requested count (ties: higher total score), so "8 clips" means 8 whenever
    the content allows it.
    """
    llm_used = any(c.scores.llm is not None for c in candidates)
    ranked = sorted(
        candidates, key=lambda c: (_tier(c, llm_used), c.scores.final), reverse=True
    )
    target = cfg.target_clips
    caps = sorted({cfg.max_clip_s, *(c for c in (60.0, 45.0, 30.0, 22.0) if cfg.min_clip_s <= c < cfg.max_clip_s)}, reverse=True)
    best: list[ClipCandidate] = []
    best_score = -1.0
    for cap in caps:
        picked = _greedy(ranked, target, cap)
        score = sum(c.scores.final for c in picked)
        if len(picked) > len(best) or (len(picked) == len(best) and score > best_score):
            best, best_score = picked, score
        if len(best) >= target:
            break
    best.sort(key=lambda c: c.scores.final, reverse=True)
    for i, cand in enumerate(best):
        cand.selected = True
        cand.id = f"clip_{i + 1:02d}"
    return best


# ---------------------------------------------------------------------------
# "Make more anyway": extra picks when the content can't fill the count
# ---------------------------------------------------------------------------
def filler_candidates(
    words: list,
    speech: list[SpeechSegment],
    cuts: list[float],
    duration: float,
    taken: list[ClipCandidate],
    need: int,
    cfg: Config,
) -> list[ClipCandidate]:
    """Fixed-length windows from the parts of the video no clip uses yet, best
    speech coverage first, each opening on a scene cut when one is near.

    Only used when the user explicitly asks for the full count after being told
    the video had fewer standalone moments, so these are marked as extra picks.
    """
    if need <= 0 or duration <= 0:
        return []
    busy = sorted((max(0.0, c.start - 0.5), min(duration, c.end + 0.5)) for c in taken)
    gaps: list[tuple[float, float]] = []
    cursor = 0.0
    for a, b in busy:
        if a > cursor:
            gaps.append((cursor, a))
        cursor = max(cursor, b)
    if duration > cursor:
        gaps.append((cursor, duration))

    # Size the extra picks to the time that's left: as long as the real clips
    # when there's room, shorter (never under ~6s) when the user wants many
    # clips from a short video.
    lens = sorted(c.duration for c in taken)
    length = lens[len(lens) // 2] if lens else 25.0
    usable = sum(b - a for a, b in gaps if b - a >= 6.0)
    if usable:
        length = min(length, usable / need * 0.95)
    length = max(6.0, min(length, cfg.max_clip_s, 45.0))
    if not cfg.length_auto:
        length = max(cfg.min_clip_s, min(length, cfg.max_clip_s))
    min_len = min(length, max(5.0, length * 0.6))
    free = [(a, b) for a, b in gaps if b - a >= min_len]

    sig = Signals.build(speech, cuts)
    windows: list[tuple[float, float]] = []
    for a, b in free:
        s = a
        while b - s >= min_len:
            i = bisect_left(sig.cuts, s)
            if i < len(sig.cuts) and sig.cuts[i] < s + 2.0 and b - sig.cuts[i] >= min_len:
                s = sig.cuts[i]  # open on a fresh shot
            e = min(b, s + length)
            windows.append((s, e))
            s = e

    def density(w: tuple[float, float]) -> float:
        return sig.speech_covered(*w) / max(0.1, w[1] - w[0])

    best = sorted(windows, key=lambda w: (density(w), w[1] - w[0]), reverse=True)[:need]
    best.sort()
    used = [int(c.id.split("_")[-1]) for c in taken if c.id.split("_")[-1].isdigit()]
    next_no = max(used, default=0) + 1
    out: list[ClipCandidate] = []
    for k, (s, e) in enumerate(best):
        text = " ".join(w.text.strip() for w in words if w.end > s and w.start < e).strip()
        d = density((s, e))
        out.append(ClipCandidate(
            id=f"clip_{next_no + k:02d}",
            start=round(s, 3), end=round(e, 3), duration=round(e - s, 3),
            transcript=text,
            scores=ClipScores(heuristic=HeuristicScore(speech_density=round(d, 3)), final=round(0.1 + 0.25 * d, 3)),
            selected=True,
            filler=True,
        ))
    return out


# ---------------------------------------------------------------------------
# "Split into parts": the whole video as sequential Part 1..N
# ---------------------------------------------------------------------------
def part_count(duration: float, target: float, hard_max: float) -> int:
    """Balanced count: 20 min at 5 min -> 4; 21 min at 5 -> 4 parts of 5:15;
    never a part longer than hard_max (platform limits)."""
    if duration <= 0 or target <= 0:
        return 1
    n = max(1, round(duration / target))
    while duration / n > hard_max * 0.97:
        n += 1
    return n


def best_cut(t: float, window: float, words: list, cuts: list[float]) -> float:
    """The most natural cut near t. A sentence end wins clearly (so the next part opens on
    a full sentence, never "of hesitation, the..."); then a long pause; a scene change
    adds a little when it falls in that gap. A scene change on its own is used only where
    nobody is speaking near t (music, action)."""
    best, best_score, spoken = t, -1e9, False
    for a, b in zip(words, words[1:]):
        if b.start < t - window or a.end > t + window:
            continue
        spoken = True
        gap = max(0.0, b.start - a.end)
        mid = (a.end + b.start) / 2
        score = (min(gap, 1.5) * 1.5 + (4.0 if ends_sentence(a.text) else 0.0)
                 - abs(mid - t) / max(window, 1.0))
        if any(a.end - 0.25 <= c <= b.start + 0.25 for c in cuts):
            score += 0.8
        if score > best_score:
            best, best_score = mid, score
    if not spoken:
        for c in cuts:
            if abs(c - t) <= window:
                score = 1.0 - abs(c - t) / max(window, 1.0)
                if score > best_score:
                    best, best_score = c, score
    return best


def plan_parts(
    duration: float, target: float, words: list, cuts: list[float], hard_max: float | None = None,
) -> list[tuple[float, float]]:
    """Split [0, duration] into balanced parts cut at natural pauses."""
    hard_max = hard_max or target * 1.15
    n = part_count(duration, target, hard_max)
    if n == 1:
        return [(0.0, round(duration, 3))]
    ideal = duration / n
    window = min(25.0, ideal * 0.12)  # wide enough to reach a sentence end
    bounds = [0.0]
    for k in range(1, n):
        t = k * ideal
        c = best_cut(t, window, words, cuts)
        # keep every part within the hard limit and moving forward
        if c - bounds[-1] > hard_max or c <= bounds[-1] + 1.0:
            c = t
        bounds.append(c)
    bounds.append(duration)
    if bounds[-1] - bounds[-2] > hard_max:  # last part: re-balance onto the plain grid
        bounds = [k * ideal for k in range(n)] + [duration]
    return [(round(a, 3), round(b, 3)) for a, b in zip(bounds, bounds[1:])]


def part_candidates(
    duration: float, target: float, words: list, cuts: list[float], hard_max: float | None = None,
) -> list[ClipCandidate]:
    spans = plan_parts(duration, target, words, cuts, hard_max)
    n = len(spans)
    out = []
    for i, (s, e) in enumerate(spans, start=1):
        text = " ".join(w.text.strip() for w in words if w.end > s and w.start < e).strip()
        out.append(ClipCandidate(
            id=f"clip_{i:02d}", start=s, end=e, duration=round(e - s, 3), transcript=text,
            scores=ClipScores(final=0.0), suggested_title=f"Part {i} of {n}",
            selected=True, part_index=i, part_total=n,
        ))
    return out
