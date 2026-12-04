"""Stage 5: plan.

Turn a selected clip (a time range) into an EditPlan: the non-destructive
record of every transformation (SPEC Sections 4 & 6). Reframe fills in the crop
keyframes; caption/render read the rest. The original media is never touched.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right

from ..schemas import AudioPlan, ClipCandidate, EditPlan, EffectsPlan, Word
from ..styles import DEFAULT_STYLE_ID

# Output dimensions per aspect (width:height). 720p short side keeps files small
# (the social default, ~half the size of 1080p at similar quality).
_ASPECT_DIMS = {
    "9:16": (720, 1280),
    "4:5": (720, 900),
    "1:1": (720, 720),
    "16:9": (1280, 720),
}
ASPECTS = tuple(_ASPECT_DIMS) + ("original",)


def aspect_dims(aspect: str, src_w: int | None = None, src_h: int | None = None) -> tuple[int, int]:
    """"original" keeps the source's own shape (short side 720, or smaller if the source is)."""
    if aspect == "original":
        if not src_w or not src_h:
            return 1280, 720
        scale = min(1.0, 720 / min(src_w, src_h))
        return max(2, int(round(src_w * scale)) // 2 * 2), max(2, int(round(src_h * scale)) // 2 * 2)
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


def tighten_to_words(start: float, end: float, words: list[Word], min_len: float = 1.0) -> tuple[float, float]:
    """Trim dead air at a clip's edges: snap to the first and last word spoken
    inside [start, end]. Leaves the range alone if that would make it too short.
    (Idea from the web_dashboard branch; word-level instead of VAD-level so the
    cut lands on the actual first syllable.)"""
    inside = [w for w in words if w.end > start and w.start < end]
    if not inside:
        return start, end
    ns = max(start, inside[0].start)
    ne = min(end, inside[-1].end)
    return (ns, ne) if ne - ns >= min_len else (start, end)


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
    denoise: bool = False,
    trim_silence: bool = False,
    strip_metadata: bool = True,
    exact: bool = False,
    src_w: int | None = None,
    src_h: int | None = None,
) -> EditPlan:
    out_w, out_h = aspect_dims(aspect, src_w, src_h)
    t_in, t_out = candidate.start, candidate.end
    if words and trim_silence:
        t_in, t_out = tighten_to_words(t_in, t_out, words)
    if words and not exact:  # exact: sequential parts keep their cut points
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
        strip_metadata=strip_metadata,
        audio=AudioPlan(normalize_lufs=-14.0 if normalize_audio else None, denoise=denoise),
        effects=effects or EffectsPlan(),
    )
