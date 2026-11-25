"""Stage 7: caption (+ title card / watermark overlays).

Build an ASS subtitle file for a clip from the word-level transcript. Words are
shifted to clip-local time and grouped into short cues (by word count, duration,
sentence end or a pause). ASS + libass gives styling, outline, animation and
safe-area positioning; FFmpeg burns it in the render stage.

Resolution-independent: font sizes and margins are fractions of the output
height (see styles.py), converted to px here against the plan's out_h.

Caption fit is *checked*, not assumed: each cue's rendered width is estimated
from the font size; cues that would exceed the style's line budget are scaled
down (per-cue \\fs override) and the result is reported to QA.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

from ..schemas import EditPlan, Word
from ..styles import CaptionStyle
from ..text import ends_sentence

_PAUSE_BREAK_S = 0.6      # a pause this long always starts a new cue
_BRIDGE_GAP_S = 0.4       # shorter gaps are bridged so captions don't flicker
_MIN_CUE_S = 0.25
CUE_LEAD_S = 0.06         # show each caption a hair early: perfectly on the sound reads as late
_SAFE_X = 0.07            # horizontal safe margin (fraction of width) each side


@dataclass
class CaptionStats:
    n_cues: int = 0
    max_lines: int = 0
    fits: bool = True
    shrunk_cues: int = 0
    cue_starts: list = None  # clip-local start time of each caption line (sound effects)


@dataclass
class Cue:
    start: float
    end: float
    words: list[Word]

    @property
    def text(self) -> str:
        return " ".join(w.text.strip() for w in self.words).strip()


def ass_ts(seconds: float) -> str:
    if seconds < 0:
        seconds = 0.0
    cs = int(round(seconds * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h:d}:{m:02d}:{s:02d}.{cs:02d}"


def escape(text: str) -> str:
    """Neutralise ASS override syntax in transcript text."""
    return text.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ")


def group_cues(words: list[Word], style: CaptionStyle) -> list[Cue]:
    cues: list[Cue] = []
    buf: list[Word] = []
    for i, w in enumerate(words):
        if buf and (w.start - buf[-1].end) >= _PAUSE_BREAK_S:
            cues.append(Cue(buf[0].start, buf[-1].end, buf))
            buf = []
        buf.append(w)
        dur = w.end - buf[0].start
        if (
            len(buf) >= style.max_words_per_cue
            or dur >= style.max_cue_seconds
            or ends_sentence(w.text)
        ):
            cues.append(Cue(buf[0].start, w.end, buf))
            buf = []
    if buf:
        cues.append(Cue(buf[0].start, buf[-1].end, buf))

    # Bridge small gaps; enforce a minimum on-screen time.
    for a, b in zip(cues, cues[1:]):
        if 0 <= b.start - a.end < _BRIDGE_GAP_S:
            a.end = b.start
    for c in cues:
        if c.end - c.start < _MIN_CUE_S:
            c.end = c.start + _MIN_CUE_S
    for a, b in zip(cues, cues[1:]):  # never overlap after the min-duration bump
        if a.end > b.start:
            a.end = b.start
    prev_end = 0.0
    for c in cues:  # small lead-in, never before the previous caption ends
        c.start = max(prev_end, c.start - CUE_LEAD_S, 0.0)
        prev_end = c.end
    return cues


def _char_w(style: CaptionStyle) -> float:
    """Average glyph advance as a fraction of font size (bold sans, rough)."""
    return 0.62 if style.uppercase else 0.53


def estimate_lines(text: str, font_px: float, avail_px: float, style: CaptionStyle) -> int:
    if not text:
        return 0
    width = len(text) * font_px * _char_w(style)
    return max(1, math.ceil(width / max(avail_px, 1.0)))


def _anim_prefix(style: CaptionStyle, first: bool = True) -> str:
    if style.animation == "pop":
        return r"{\fad(60,40)\fscx80\fscy80\t(0,90,\fscx108\fscy108)\t(90,170,\fscx100\fscy100)}"
    if style.animation == "bounce":
        return r"{\fad(60,40)\fscx70\fscy70\t(0,120,\fscx116\fscy116)\t(120,200,\fscx94\fscy94)\t(200,260,\fscx100\fscy100)}"
    if style.animation == "flip":
        return r"{\fad(90,50)\frx70\t(0,220,\frx0)}"
    if style.animation == "fade":
        return r"{\fad(120,100)}"
    if style.animation == "karaoke" and first:
        return r"{\fad(80,0)}"
    return ""


def localise_words(words: list[Word], t_in: float, t_out: float) -> list[Word]:
    local: list[Word] = []
    for w in words:
        if w.end <= t_in or w.start >= t_out:
            continue
        local.append(Word(
            start=max(0.0, w.start - t_in),
            end=max(0.0, min(w.end, t_out) - t_in),
            text=w.text,
        ))
    return local


def build_ass(
    words: list[Word],
    plan: EditPlan,
    style: CaptionStyle,
    out_path: Path,
    joiner: str = " ",
) -> CaptionStats:
    """Write an ASS file for the clip (captions + overlays). Returns fit stats.

    `joiner` glues tokens into a line: " " normally, "" for scripts written
    without spaces (Japanese, Chinese, Thai translations)."""
    W, H = plan.out_w, plan.out_h
    local = localise_words(words, plan.in_, plan.out)

    font_px = max(12, int(round(style.size_frac * H)))
    margin_v = int(round(style.margin_v_frac * H))
    margin_h = int(round(_SAFE_X * W))
    avail = W - 2 * margin_h

    title_px = max(14, int(round(0.042 * H if H >= W else 0.055 * H)))
    title_margin = int(round(0.10 * H if H > W else 0.06 * H))
    mark_px = max(12, int(round((0.026 if H > W else 0.032) * H)))

    header = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        f"PlayResX: {W}\n"
        f"PlayResY: {H}\n"
        "WrapStyle: 0\n"
        "ScaledBorderAndShadow: yes\n"
        "YCbCr Matrix: TV.709\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
        "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, "
        "ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, "
        "MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,{style.font},{font_px},{style.primary},&H000000FF,"
        f"{style.outline_colour},{style.back_colour},{style.bold},0,0,0,100,100,0,0,"
        f"{style.border_style},{style.outline},{style.shadow},{style.alignment},"
        f"{margin_h},{margin_h},{margin_v},1\n"
        f"Style: Hook,{style.font},{title_px},&H00FFFFFF,&H000000FF,&H00141414,"
        f"&H00141414,-1,0,0,0,100,100,0,0,3,{max(8, title_px // 3)},0,8,"
        f"{margin_h},{margin_h},{title_margin},1\n"
        f"Style: Mark,{style.font},{mark_px},&H60FFFFFF,&H000000FF,&H80000000,"
        f"&H00000000,-1,0,0,0,100,100,0,0,1,1.5,0,9,{margin_h},{margin_h},"
        f"{int(0.03 * H)},1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, "
        "Effect, Text\n"
    )

    def dialogue(start: float, end: float, text: str, layer: int = 0, style_name: str = "Default") -> str:
        return f"Dialogue: {layer},{ass_ts(start)},{ass_ts(end)},{style_name},,0,0,0,,{text}\n"

    stats = CaptionStats(cue_starts=[])
    lines = [header]

    for cue in (group_cues(local, style) if plan.effects.captions else []):
        raw = joiner.join(w.text.strip() for w in cue.words).strip()
        if not raw:
            continue
        shown = raw.upper() if style.uppercase else raw
        n_lines = estimate_lines(shown, font_px, avail, style)
        fs_tag = ""
        cue_px = font_px
        if n_lines > style.max_lines:
            cue_px = max(int(font_px * 0.6), int(font_px * style.max_lines / n_lines * 0.98))
            fs_tag = rf"{{\fs{cue_px}}}"
            stats.shrunk_cues += 1
            n_lines = estimate_lines(shown, cue_px, avail, style)
        # A single long word ("EVERYTHING" in big caps) can't wrap: shrink the
        # whole line until it fits instead of letting it run off the frame.
        longest = max((len(w.text.strip()) for w in cue.words), default=0)
        word_px = int(avail / max(1.0, longest * _char_w(style)) * 0.97)
        if longest and word_px < cue_px:
            if not fs_tag:
                stats.shrunk_cues += 1  # count each cue once
            cue_px = max(int(font_px * 0.45), word_px)
            fs_tag = rf"{{\fs{cue_px}}}"
            n_lines = estimate_lines(shown, cue_px, avail, style)
        if longest * cue_px * _char_w(style) > avail * 1.02:
            stats.fits = False
        stats.max_lines = max(stats.max_lines, n_lines)
        if n_lines > style.max_lines + 1:
            stats.fits = False
        stats.n_cues += 1
        stats.cue_starts.append(round(cue.start, 3))

        if style.animation == "typewriter":
            # Words appear one by one; hidden words keep their space so the line never jumps.
            ws = cue.words
            for i, w in enumerate(ws):
                seg_start = cue.start if i == 0 else w.start
                seg_end = ws[i + 1].start if i + 1 < len(ws) else cue.end
                if seg_end <= seg_start:
                    continue
                parts = []
                for k, other in enumerate(ws):
                    token = escape(other.text.strip().upper() if style.uppercase else other.text.strip())
                    parts.append(token if k <= i else rf"{{\alpha&HFF&}}{token}{{\r}}")
                lines.append(dialogue(seg_start, seg_end, fs_tag + joiner.join(parts)))
        elif style.animation == "karaoke":
            ws = cue.words
            for i, w in enumerate(ws):
                seg_start = cue.start if i == 0 else w.start
                seg_end = ws[i + 1].start if i + 1 < len(ws) else cue.end
                if seg_end <= seg_start:
                    continue
                parts = []
                for k, other in enumerate(ws):
                    token = escape(other.text.strip().upper() if style.uppercase else other.text.strip())
                    if k == i:
                        token = rf"{{\c{style.highlight}\fscx112\fscy112}}{token}{{\r}}"
                    parts.append(token)
                prefix = _anim_prefix(style, first=(i == 0))
                lines.append(dialogue(seg_start, seg_end, fs_tag + prefix + joiner.join(parts)))
        else:
            lines.append(dialogue(cue.start, cue.end, fs_tag + _anim_prefix(style) + escape(shown)))

    fx = plan.effects
    duration = plan.duration
    if fx.hook_title:
        end = min(fx.hook_title_s, max(0.5, duration - 0.2))
        title = escape(fx.hook_title.strip())[:90]
        lines.append(dialogue(
            0.0, end,
            r"{\fad(120,260)\fscx85\fscy85\t(0,140,\fscx104\fscy104)\t(140,240,\fscx100\fscy100)}"
            + title,
            layer=2, style_name="Hook",
        ))
    if fx.watermark:
        from .watermark import ass_anchor, corner_plan

        # Smart placement waits for the hook title to clear the top of the frame.
        start = min(fx.hook_title_s, duration) if (fx.hook_title and fx.watermark_position == "smart") else 0.0
        segs = corner_plan(fx.watermark_position, fx.watermark_motion, fx.watermark_every,
                           duration, style.alignment, start)
        alpha = f"{round((1 - max(0.1, min(1.0, fx.watermark_opacity))) * 255):02X}"
        text = escape(fx.watermark.strip())[:40]
        for t0, t1, corner in segs:
            an, x, y = ass_anchor(corner, W, H)
            fad = r"\fad(300,300)" if fx.watermark_motion in ("hop", "roam") or t0 > 0 else ""
            lines.append(dialogue(t0, t1, rf"{{\an{an}\pos({x},{y})\alpha&H{alpha}&{fad}}}" + text,
                                  layer=1, style_name="Mark"))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("".join(lines), encoding="utf-8")
    return stats
