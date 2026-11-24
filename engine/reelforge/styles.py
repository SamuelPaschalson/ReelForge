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

from dataclasses import dataclass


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
    # Big, bold, centred, punchy pop-in: the dominant short-form look.
    "bold_center": CaptionStyle(
        id="bold_center", label="Bold pop", size_frac=0.058, alignment=5,
        outline=5.0, shadow=2.0, uppercase=True, max_words_per_cue=3,
        margin_v_frac=0.0, animation="pop",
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
}

DEFAULT_STYLE_ID = "bold_center"
STYLE_IDS = tuple(_STYLES)


def get_style(style_id: str | None) -> CaptionStyle:
    return _STYLES.get(style_id or DEFAULT_STYLE_ID, _STYLES[DEFAULT_STYLE_ID])
