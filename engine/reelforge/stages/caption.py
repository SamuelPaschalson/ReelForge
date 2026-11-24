"""Stage 7 — caption.

Build an ASS subtitle file for a clip from the word-level transcript. Words are
shifted to clip-local time and grouped into short cues (by word count, duration,
or sentence end). ASS + libass gives styling, outline and safe-area positioning;
FFmpeg burns it in the render stage.

Resolution-independent: font size and margins are fractions of the output
height (see styles.py), converted to px here against the plan's out_h.
"""

from __future__ import annotations

from pathlib import Path

from ..schemas import EditPlan, Word
from ..styles import CaptionStyle


def _ass_ts(seconds: float) -> str:
    if seconds < 0:
        seconds = 0.0
    cs = int(round(seconds * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h:d}:{m:02d}:{s:02d}.{cs:02d}"


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "(").replace("}", ")").replace("\n", " ")


def _group_cues(words: list[Word], style: CaptionStyle) -> list[tuple[float, float, str]]:
    cues: list[tuple[float, float, str]] = []
    buf: list[Word] = []
    start = 0.0
    for w in words:
        if not buf:
            start = w.start
        buf.append(w)
        dur = w.end - start
        ends_sentence = w.text.strip().endswith((".", "?", "!", "…"))
        if len(buf) >= style.max_words_per_cue or dur >= style.max_cue_seconds or ends_sentence:
            text = " ".join(x.text.strip() for x in buf).strip()
            cues.append((start, w.end, text))
            buf = []
    if buf:
        text = " ".join(x.text.strip() for x in buf).strip()
        cues.append((start, buf[-1].end, text))
    return cues


def build_ass(
    words: list[Word],
    plan: EditPlan,
    style: CaptionStyle,
    out_path: Path,
) -> int:
    """Write an ASS file for the clip. Returns the number of cues written."""
    # Words within the clip, shifted to clip-local time.
    local: list[Word] = []
    for w in words:
        if w.end <= plan.in_ or w.start >= plan.out:
            continue
        local.append(
            Word(
                start=max(0.0, w.start - plan.in_),
                end=max(0.0, min(w.end, plan.out) - plan.in_),
                text=w.text,
            )
        )

    font_px = max(12, int(round(style.size_frac * plan.out_h)))
    margin_v = int(round(style.margin_v_frac * plan.out_h))
    # Horizontal safe-area margins so long cues wrap inside the frame instead of
    # clipping at the edges (WrapStyle 0 = libass smart wrapping).
    margin_h = int(round(0.06 * plan.out_w))
    outline = style.outline
    shadow = style.shadow

    header = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        f"PlayResX: {plan.out_w}\n"
        f"PlayResY: {plan.out_h}\n"
        "WrapStyle: 0\n"
        "ScaledBorderAndShadow: yes\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
        "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, "
        "ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, "
        "MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,{style.font},{font_px},{style.primary},&H000000FF,"
        f"{style.outline_colour},&H64000000,{style.bold},0,0,0,100,100,0,0,1,"
        f"{outline},{shadow},{style.alignment},{margin_h},{margin_h},{margin_v},1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, "
        "Effect, Text\n"
    )

    lines = [header]
    for start, end, text in _group_cues(local, style):
        if not text:
            continue
        if style.uppercase:
            text = text.upper()
        lines.append(
            f"Dialogue: 0,{_ass_ts(start)},{_ass_ts(end)},Default,,0,0,0,,{_escape(text)}\n"
        )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("".join(lines), encoding="utf-8")
    return len(lines) - 1  # minus the header block
