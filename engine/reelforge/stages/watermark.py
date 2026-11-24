"""Watermark placement (pure functions, unit tested).

A watermark can be text (e.g. "@handle", drawn by libass) or an image (the
ReelForge logo or the user's own logo, overlaid by FFmpeg). Both use the same
placement plan:

  position  smart | tl | tr | bl | br
            "smart" keeps clear of the captions (opposite edge) and of the
            platform UI (TikTok/Reels/Shorts cover the top tabs and the bottom
            caption + side buttons), and waits until the hook title is gone.
  motion    static | hop | roam
            "hop" moves the mark to the next corner every N seconds, so a
            repost can't simply crop it out; "roam" does the same but
            disappears for a moment between spots (less distracting).
"""

from __future__ import annotations

from pathlib import Path

CORNERS = ("tl", "tr", "bl", "br")
HOP_ORDER = ("tr", "bl", "tl", "br")  # diagonal hops: never the same edge twice in a row
ASSET_LOGO = Path(__file__).resolve().parents[1] / "assets" / "reelforge-logo.png"


def resolve_image(value: str | None) -> str | None:
    """'reelforge' means our logo; anything else is a path that must exist."""
    if not value:
        return None
    if value == "reelforge":
        return str(ASSET_LOGO) if ASSET_LOGO.exists() else None
    return value if Path(value).exists() else None


def margins(w: int, h: int) -> tuple[int, int, int]:
    """(side, top, bottom) safe margins in px for the output frame."""
    portrait = h > w
    side = round(0.05 * w)
    top = round((0.08 if portrait else 0.05) * h)
    bottom = round((0.22 if portrait else 0.07) * h)
    return side, top, bottom


def caption_edge(alignment: int) -> str:
    if alignment in (1, 2, 3):
        return "bottom"
    if alignment in (7, 8, 9):
        return "top"
    return "middle"


def corner_plan(
    position: str,
    motion: str,
    every: float,
    duration: float,
    caption_alignment: int = 2,
    start: float = 0.0,
) -> list[tuple[float, float, str]]:
    """[(t0, t1, corner)] covering [start, duration)."""
    duration = max(0.0, duration)
    start = min(max(0.0, start), duration)
    if duration - start < 0.2:
        return []
    if position in CORNERS:
        order = [position] + [c for c in HOP_ORDER if c != position]
    else:  # smart: the edge opposite the captions first
        edge = caption_edge(caption_alignment)
        if edge == "top":
            order = ["br", "bl"]
        elif edge == "bottom":
            order = ["tr", "tl"]
        else:
            order = list(HOP_ORDER)
    if motion not in ("hop", "roam") or every <= 0:
        return [(round(start, 3), round(duration, 3), order[0])]
    every = max(2.0, every)
    gap = min(1.6, every * 0.3) if motion == "roam" else 0.0       # hidden between spots
    out: list[tuple[float, float, str]] = []
    t, k = start, 0
    while t < duration - 1e-6:
        t1 = min(duration, t + every)
        shown_end = t1 if t1 >= duration else t1 - gap
        if shown_end - t >= 0.5:
            out.append((round(t, 3), round(shown_end, 3), order[k % len(order)]))
        t, k = t1, k + 1
    return out


def enable_expr(segments: list[tuple[float, float, str]]) -> str:
    """FFmpeg enable= expression: visible only inside the segments."""
    return "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b, _ in segments) or "0"


def corner_xy(corner: str, w: int, h: int, mw: int, mh: int) -> tuple[int, int]:
    """Top-left position of an mw x mh mark in a w x h frame."""
    side, top, bottom = margins(w, h)
    x = side if corner in ("tl", "bl") else w - mw - side
    y = top if corner in ("tl", "tr") else h - mh - bottom
    return max(0, x), max(0, y)


def ass_anchor(corner: str, w: int, h: int) -> tuple[int, int, int]:
    """(\\an alignment, x, y) for a libass text mark anchored at the corner."""
    side, top, bottom = margins(w, h)
    return {
        "tl": (7, side, top),
        "tr": (9, w - side, top),
        "bl": (1, side, h - bottom),
        "br": (3, w - side, h - bottom),
    }[corner]


def piecewise(segments: list[tuple[float, float, str]], value_of) -> str:
    """FFmpeg expression choosing a value per time segment (holds the last)."""
    if not segments:
        return "0"
    expr = str(value_of(segments[-1][2]))
    for t0, t1, c in reversed(segments[:-1]):
        expr = f"if(lt(t,{t1:.3f}),{value_of(c)},{expr})"
    return expr
