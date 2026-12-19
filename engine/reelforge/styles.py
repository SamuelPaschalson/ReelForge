"""Caption style presets. Each maps to an ASS style line plus animation rules
(SPEC Section 3).

ASS colours are &HAABBGGRR (alpha, blue, green, red), alpha 00 = opaque.

Animations are libass override tags, burned in by FFmpeg, no extra renderer:
  pop      cue scales 80% -> 108% -> 100% with a quick fade (punchy, TikTok-style)
  fade     soft fade in/out
  karaoke  the currently spoken word is highlighted (colour + slight scale),
           one Dialogue event per word so timing is exact
  none     static
"""

from __future__ import annotations

import re
from dataclasses import dataclass, replace


@dataclass
class CaptionStyle:
    id: str
    label: str = ""
    font: str = "Arial"
    # Font size is a fraction of output height, so a style looks the same at
    # any resolution/aspect; converted to px at render time.
    size_frac: float = 0.060
    primary: str = "&H00FFFFFF"         # white fill
    outline_colour: str = "&H00000000"  # black outline
    highlight: str = "&H001BA4FF"       # active-word colour (karaoke): brand amber #FFA41B
    back_colour: str = "&H64000000"
    bold: int = -1                       # -1 = true in ASS
    outline: float = 3.0
    shadow: float = 0.0
    border_style: int = 1                # 1 = outline, 3 = opaque box
    # ASS alignment (numpad): 2 = bottom-center, 5 = middle-center, 8 = top-center
    alignment: int = 2
    margin_v_frac: float = 0.14
    uppercase: bool = False
    max_words_per_cue: int = 5
    max_cue_seconds: float = 2.5
    max_lines: int = 2
    animation: str = "none"              # pop | fade | karaoke | none


_STYLES: dict[str, CaptionStyle] = {
    # Big, bold, centred — the "Hormozi"-style short-form look. Kept static
    # (as it was before the v4 merge): short cues wrap within the safe area and
    # don't jump. Want the animated version? Pick Impact or Bold yellow (pop),
    # or Karaoke/Neon (word-by-word).
    "bold_center": CaptionStyle(
        id="bold_center", label="Bold", size_frac=0.055, alignment=5,
        outline=4.0, uppercase=True, max_words_per_cue=3,
        margin_v_frac=0.0, animation="none",
    ),
    # Word-by-word highlight, lower-middle placement.
    "karaoke": CaptionStyle(
        id="karaoke", label="Karaoke", size_frac=0.056, alignment=2,
        outline=5.0, shadow=2.0, uppercase=True, max_words_per_cue=4,
        margin_v_frac=0.24, animation="karaoke",
    ),
    # Clean lower-third, mixed case, gentle fade.
    "clean_lower": CaptionStyle(
        id="clean_lower", label="Clean lower", size_frac=0.046, alignment=2,
        outline=2.5, uppercase=False, max_words_per_cue=7, margin_v_frac=0.10,
        animation="fade",
    ),
    # Subtitle box (podcast / interview), high legibility on busy footage.
    "boxed": CaptionStyle(
        id="boxed", label="Boxed", size_frac=0.044, alignment=2, border_style=3,
        outline=14.0, back_colour="&H80000000", outline_colour="&H99000000",
        uppercase=False, max_words_per_cue=8, margin_v_frac=0.12, animation="fade",
    ),
    # Yellow, uppercase, heavy outline: the high-energy talking-head look.
    "bold_yellow": CaptionStyle(
        id="bold_yellow", label="Bold yellow", size_frac=0.060, alignment=5, primary="&H0000E1FF",
        outline=6.0, shadow=2.0, uppercase=True, max_words_per_cue=2, margin_v_frac=0.0,
        highlight="&H00FFFFFF", animation="pop",
    ),
    # Cyan glow on a dark outline: gaming, tech, nightlife.
    "neon": CaptionStyle(
        id="neon", label="Neon", size_frac=0.054, alignment=2, primary="&H00FFE500",
        outline_colour="&H00602A0B", outline=4.0, shadow=4.0, back_colour="&H60FF2D7A",
        uppercase=True, max_words_per_cue=4, margin_v_frac=0.22, highlight="&H007A2DFF",
        animation="karaoke",
    ),
    # Small, quiet, top of frame: lets the footage breathe.
    "minimal": CaptionStyle(
        id="minimal", label="Minimal", size_frac=0.036, alignment=8, outline=1.5, shadow=1.0,
        uppercase=False, max_words_per_cue=8, margin_v_frac=0.12, animation="fade", bold=0,
    ),
    # Impact font, huge, one or two words at a time.
    "impact": CaptionStyle(
        id="impact", label="Impact", font="Impact", size_frac=0.072, alignment=5,
        outline=5.0, shadow=3.0, uppercase=True, max_words_per_cue=2, margin_v_frac=0.0,
        animation="pop",
    ),
}

DEFAULT_STYLE_ID = "bold_center"
STYLE_IDS = tuple(_STYLES)


ANIMATIONS = ("pop", "bounce", "flip", "fade", "karaoke", "typewriter", "none")


CAPTION_SIZES = {"s": 0.8, "m": 1.0, "l": 1.2, "xl": 1.4}  # x the style's own size


def with_overrides(style: CaptionStyle, y: float | None = None, animation: str | None = None,
                   scale: float | None = None) -> CaptionStyle:
    """Caption position (0 = top .. 1 = bottom, the caption's centre), animation and size
    (a multiple of the style's own size) chosen per project, on top of any style or brand kit.
    A word too wide for the frame is still shrunk to fit, per line (caption.build_ass)."""
    changes: dict = {}
    if scale is not None and abs(float(scale) - 1.0) > 0.01:
        style = replace(style, size_frac=round(style.size_frac * max(0.7, min(1.6, float(scale))), 4))
    if animation in ANIMATIONS:
        changes["animation"] = animation
        if animation in ("karaoke", "typewriter"):
            changes["max_words_per_cue"] = min(style.max_words_per_cue, 5)
    if y is not None:
        y = max(0.04, min(0.96, float(y)))
        half = style.size_frac * 0.6  # about half a line, so the text centre lands on y
        if abs(y - 0.5) < 0.03:
            changes["alignment"], changes["margin_v_frac"] = 5, 0.0
        elif y < 0.5:
            changes["alignment"], changes["margin_v_frac"] = 8, max(0.0, y - half)
        else:
            changes["alignment"], changes["margin_v_frac"] = 2, max(0.0, 1 - y - half)
    return replace(style, **changes) if changes else style


def get_style(style_id: str | None) -> CaptionStyle:
    return _STYLES.get(style_id or DEFAULT_STYLE_ID, _STYLES[DEFAULT_STYLE_ID])


# ---- Brand Kit -> CaptionStyle ------------------------------------------------
# Fonts safe to name in ASS: libass falls back to a default if one is missing.
SAFE_FONTS = ("Arial", "Arial Black", "Impact", "Verdana", "Georgia", "Trebuchet MS", "Tahoma", "Segoe UI")
_HEX = re.compile(r"^#?([0-9a-fA-F]{6})$")
_SIZE = {"s": 0.044, "m": 0.054, "l": 0.064, "xl": 0.076}
_POSITION = {"top": (8, 0.16), "middle": (5, 0.0), "bottom": (2, 0.16)}


def hex_to_ass(value: str | None, default: str, alpha: str = "00") -> str:
    """#RRGGBB -> &HAABBGGRR (ASS colour order is blue-green-red)."""
    m = _HEX.match(str(value or "").strip())
    if not m:
        return default
    rgb = m.group(1).upper()
    return f"&H{alpha}{rgb[4:6]}{rgb[2:4]}{rgb[0:2]}"


def style_from_brand(kit: dict | None, base_id: str | None = None) -> CaptionStyle:
    """Apply a Brand Kit (caption designer output) on top of a preset.

    Every field is optional and validated; unknown or malformed values fall
    back to the preset, so a bad kit can never break a render.
    """
    base = get_style((kit or {}).get("preset") or base_id)
    if not kit:
        return base
    changes: dict = {"id": f"brand:{base.id}"}
    font = kit.get("font")
    if font in SAFE_FONTS:
        changes["font"] = font
    if str(kit.get("size", "")).lower() in _SIZE:
        changes["size_frac"] = _SIZE[str(kit["size"]).lower()]
    none = lambda key: str(kit.get(key, "")).lower() == "none"  # noqa: E731 - "transparent" swatch
    text_none, outline_none = none("textColor"), none("outlineColor")
    if text_none and outline_none:  # both invisible would hide the captions: keep readable text
        text_none = False
    changes["primary"] = "&HFF000000" if text_none else hex_to_ass(kit.get("textColor"), base.primary)
    if outline_none:
        changes["outline"], changes["shadow"] = 0.0, 0.0
        changes["outline_colour"] = "&HFF000000"
    else:
        changes["outline_colour"] = hex_to_ass(kit.get("outlineColor"), base.outline_colour)
        if text_none:  # hollow text needs a visible stroke
            changes["outline"] = max(base.outline, 4.0)
    # "none" highlight: the active karaoke word keeps the text colour (it still pops in size)
    changes["highlight"] = changes["primary"] if none("highlightColor") else hex_to_ass(kit.get("highlightColor"), base.highlight)
    if kit.get("boxed") is True and none("boxColor"):
        changes["border_style"] = 1
    elif kit.get("boxed") is True:
        changes["border_style"] = 3
        changes["outline"] = 14.0
        changes["outline_colour"] = hex_to_ass(kit.get("boxColor") or "#000000", "&H40000000", alpha="40")
        changes["back_colour"] = changes["outline_colour"]
    elif kit.get("boxed") is False:
        changes["border_style"] = 1
    pos = str(kit.get("position", "")).lower()
    if pos in _POSITION:
        changes["alignment"], changes["margin_v_frac"] = _POSITION[pos]
    if isinstance(kit.get("uppercase"), bool):
        changes["uppercase"] = kit["uppercase"]
    if kit.get("animation") in ANIMATIONS:
        changes["animation"] = kit["animation"]
        if kit["animation"] == "karaoke":
            changes["max_words_per_cue"] = min(base.max_words_per_cue, 4)
    return replace(base, **changes)
