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

# Fonts we expose in the brand kit (widely available to libass on Windows/macOS).
SAFE_FONTS = {"Arial", "Impact", "Verdana", "Georgia", "Trebuchet MS", "Tahoma", "Courier New"}
_POSITION_ALIGN = {"bottom": (2, 0.12), "center": (5, 0.0), "top": (8, 0.10)}
_SIZE_FRAC = {"small": 0.045, "medium": 0.055, "large": 0.068}


def get_style(style_id: str | None) -> CaptionStyle:
    return _STYLES.get(style_id or DEFAULT_STYLE_ID, _STYLES[DEFAULT_STYLE_ID])


def ass_color(hex_str: str, default: str = "&H00FFFFFF") -> str:
    """Convert '#RRGGBB' to an ASS '&H00BBGGRR' colour string."""
    if not isinstance(hex_str, str):
        return default
    h = hex_str.lstrip("#")
    if len(h) != 6 or any(c not in "0123456789abcdefABCDEF" for c in h):
        return default
    r, g, b = h[0:2], h[2:4], h[4:6]
    return f"&H00{b}{g}{r}".upper()


def style_from_config(config: dict) -> CaptionStyle:
    """Build a CaptionStyle from a brand-kit config, starting from a base preset.

    Recognised keys (all optional): preset, font, size (small|medium|large),
    position (bottom|center|top), textColor (#hex), outlineColor (#hex),
    uppercase (bool). Unknown/invalid values fall back to the preset.
    """
    base = get_style(config.get("preset"))
    font = config.get("font")
    pos = config.get("position")
    size = config.get("size")
    align, margin = _POSITION_ALIGN.get(pos, (base.alignment, base.margin_v_frac))
    return CaptionStyle(
        id="custom",
        font=font if font in SAFE_FONTS else base.font,
        size_frac=_SIZE_FRAC.get(size, base.size_frac),
        primary=ass_color(config.get("textColor"), base.primary),
        outline_colour=ass_color(config.get("outlineColor"), base.outline_colour),
        bold=base.bold,
        outline=base.outline,
        shadow=base.shadow,
        alignment=align,
        margin_v_frac=margin,
        uppercase=bool(config.get("uppercase", base.uppercase)),
        max_words_per_cue=base.max_words_per_cue,
        max_cue_seconds=base.max_cue_seconds,
    )
