"""Caption style presets. Each maps to an ASS style line (SPEC Section 3).

v1 ships a few sensible defaults. Later these become rows in `subtitle_styles`
and user-editable presets; the shape here matches that future schema.

ASS colours are &HAABBGGRR (alpha, blue, green, red), alpha 00 = opaque.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class CaptionStyle:
    id: str
    font: str = "Arial"
    # Font size is expressed as a fraction of output height, so a style looks
    # the same at any resolution/aspect; converted to px at render time.
    size_frac: float = 0.060
    primary: str = "&H00FFFFFF"     # white fill
    outline_colour: str = "&H00000000"  # black outline
    bold: int = -1                   # -1 = true in ASS
    outline: float = 3.0
    shadow: float = 0.0
    # ASS alignment (numpad): 2 = bottom-center, 5 = middle-center, 8 = top-center
    alignment: int = 2
    margin_v_frac: float = 0.14      # vertical margin as fraction of height
    uppercase: bool = False
    max_words_per_cue: int = 5
    max_cue_seconds: float = 2.5


_STYLES: dict[str, CaptionStyle] = {
    # Big, bold, centered — the "Hormozi"-style short-form look.
    # size_frac kept modest + short cues so text wraps within the safe area
    # rather than overflowing the frame width.
    "bold_center": CaptionStyle(
        id="bold_center", size_frac=0.055, alignment=5, bold=-1,
        outline=4.0, uppercase=True, max_words_per_cue=3, margin_v_frac=0.0,
    ),
    # Clean lower-third, mixed case.
    "clean_lower": CaptionStyle(
        id="clean_lower", size_frac=0.050, alignment=2, bold=-1,
        outline=2.5, uppercase=False, max_words_per_cue=7, margin_v_frac=0.12,
    ),
}

DEFAULT_STYLE_ID = "bold_center"


def get_style(style_id: str | None) -> CaptionStyle:
    return _STYLES.get(style_id or DEFAULT_STYLE_ID, _STYLES[DEFAULT_STYLE_ID])
