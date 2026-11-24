"""Stage 5: plan.

Turn a selected clip (a time range) into an EditPlan: the non-destructive
record of every transformation (SPEC Sections 4 & 6). Reframe fills in the crop
keyframes; caption/render read the rest. The original media is never touched.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right

from ..schemas import AudioPlan, ClipCandidate, EditPlan, EffectsPlan, Word
from ..styles import DEFAULT_STYLE_ID

# Output dimensions per aspect (width:height). 1080-wide is the short-form norm.
_ASPECT_DIMS = {
    "9:16": (1080, 1920),
    "4:5": (1080, 1350),
    "1:1": (1080, 1080),
    "16:9": (1920, 1080),
}
ASPECTS = tuple(_ASPECT_DIMS)


def aspect_dims(aspect: str) -> tuple[int, int]:
    if aspect not in _ASPECT_DIMS:
        raise ValueError(f"Unsupported aspect '{aspect}'. Options: {sorted(_ASPECT_DIMS)}")
    return _ASPECT_DIMS[aspect]


def padded_bounds(
    start: float,
    end: float,
    words: list[Word],
    source_duration: float,
    lead: float = 0.12,
    tail: float = 0.35,
) -> tuple[float, float]:
    """Widen [start, end] slightly so the first syllable isn't clipped and the
    last word can ring out, without bleeding into the neighbouring words.

    Whisper word timestamps sit right on the phoneme edges; cutting exactly on
    them produces the "chopped" feel of cheap auto-clippers.
    """
    starts = [w.start for w in words]
    ends = [w.end for w in words]
    # Previous word that ends at/before our start, next word that starts after our end.
    i = bisect_right(ends, start + 1e-3) - 1
    prev_end = ends[i] if i >= 0 and ends[i] <= start + 1e-3 else 0.0
    j = bisect_left(starts, end - 1e-3)
    while j < len(starts) and starts[j] < end - 1e-3:
        j += 1
    next_start = starts[j] if j < len(starts) else (source_duration or end + tail)

    new_start = max(0.0, prev_end, start - lead)
    # Leave a hair of silence before the next word rather than its first sound.
    new_end = min(end + tail, max(end, next_start - 0.05))
    if source_duration:
        new_end = min(new_end, source_duration)
    return round(new_start, 3), round(max(new_end, new_start + 0.1), 3)


def build_plan(
    candidate: ClipCandidate,
    source_path: str,
    aspect: str = "9:16",
    caption_style_id: str = DEFAULT_STYLE_ID,
    normalize_audio: bool = True,
    words: list[Word] | None = None,
    source_duration: float = 0.0,
    lead_pad: float = 0.12,
    tail_pad: float = 0.35,
    effects: EffectsPlan | None = None,
) -> EditPlan:
    out_w, out_h = aspect_dims(aspect)
    t_in, t_out = candidate.start, candidate.end
    if words:
        t_in, t_out = padded_bounds(t_in, t_out, words, source_duration, lead_pad, tail_pad)
    return EditPlan(
        source_asset=source_path,
        in_=t_in,
        out=t_out,
        aspect=aspect,
        out_w=out_w,
        out_h=out_h,
        crop_keyframes=[],  # filled by reframe
        caption_style_id=caption_style_id,
        audio=AudioPlan(normalize_lufs=-14.0 if normalize_audio else None),
        effects=effects or EffectsPlan(),
    )
