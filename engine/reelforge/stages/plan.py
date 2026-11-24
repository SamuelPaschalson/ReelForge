"""Stage 5 — plan.

Turn a selected clip (a time range) into an EditPlan: the non-destructive
record of every transformation (SPEC Sections 4 & 6). Reframe fills in the crop
keyframes; caption/render read the rest. The original media is never touched.
"""

from __future__ import annotations

from ..schemas import AudioPlan, ClipCandidate, EditPlan
from ..styles import DEFAULT_STYLE_ID

# Output dimensions per aspect (width:height). 1080-wide is the short-form norm.
_ASPECT_DIMS = {
    "9:16": (1080, 1920),
    "4:5": (1080, 1350),
    "1:1": (1080, 1080),
    "16:9": (1920, 1080),
}


def aspect_dims(aspect: str) -> tuple[int, int]:
    if aspect not in _ASPECT_DIMS:
        raise ValueError(f"Unsupported aspect '{aspect}'. Options: {sorted(_ASPECT_DIMS)}")
    return _ASPECT_DIMS[aspect]


def build_plan(
    candidate: ClipCandidate,
    source_path: str,
    aspect: str = "9:16",
    caption_style_id: str = DEFAULT_STYLE_ID,
    normalize_audio: bool = True,
    denoise: bool = False,
    in_override: float | None = None,
    out_override: float | None = None,
) -> EditPlan:
    out_w, out_h = aspect_dims(aspect)
    return EditPlan(
        source_asset=source_path,
        in_=in_override if in_override is not None else candidate.start,
        out=out_override if out_override is not None else candidate.end,
        aspect=aspect,
        out_w=out_w,
        out_h=out_h,
        crop_keyframes=[],  # filled by reframe
        caption_style_id=caption_style_id,
        audio=AudioPlan(normalize_lufs=-14.0 if normalize_audio else None, denoise=denoise),
    )
