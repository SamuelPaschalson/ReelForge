"""Max edit: a high-energy, recap/commentary-channel editing style.

* Punch-ins: the picture jumps in (about 12%) at the start of every other
  spoken line and holds until the next line, then cuts back. Captions, the
  watermark and overlays are drawn afterwards, so they never zoom.
* Colour looks: graded presets applied to the picture.

Jump cuts inside a clip and speed ramps change timing and come with caption
re-timing in a later step.
"""

from __future__ import annotations

GRADES = {
    "cinematic": "eq=contrast=1.08:saturation=1.05,colorbalance=rs=-0.04:bs=0.05:rh=0.05:bh=-0.04,vignette=PI/6",
    "vivid": "eq=contrast=1.06:saturation=1.3",
    "moody": "eq=contrast=1.12:brightness=-0.03:saturation=0.85,vignette=PI/5",
    "warm": "colorbalance=rs=0.05:rm=0.03:bs=-0.04,eq=saturation=1.1",
}

PUNCH_ZOOM = 1.12
MIN_LINE_S = 1.4      # shorter lines merge into the next, so it never flickers
MAX_PUNCHES = 40      # keeps the filter expression small


def punch_segments(words: list, clip_in: float, clip_out: float) -> list[list[float]]:
    """[start, end, zoom] in clip seconds: alternate lines are punched in."""
    if not words:
        return []
    starts = [words[0].start]
    for prev, w in zip(words, words[1:]):
        ends_line = prev.text.strip().endswith((".", "?", "!")) or (w.start - prev.end) >= 0.4
        if ends_line and w.start - starts[-1] >= MIN_LINE_S:
            starts.append(w.start)
    starts = [max(clip_in, s) for s in starts] + [clip_out]
    out = []
    for i in range(len(starts) - 1):
        a, b = starts[i] - clip_in, starts[i + 1] - clip_in
        if i % 2 == 1 and b - a >= 0.6:   # every other line: in, then back out
            out.append([round(a, 3), round(b, 3), PUNCH_ZOOM])
    return out[:MAX_PUNCHES]


def punch_filter(punches: list[list[float]], w: int, h: int) -> str:
    """Scale up during each punch (frame-accurate), then crop back to the frame."""
    zoom = "1+" + "+".join(f"{z - 1:.3f}*between(t,{a:.3f},{b:.3f})" for a, b, z in punches)
    return (f"scale=w='trunc({w}*({zoom})/2)*2':h='trunc({h}*({zoom})/2)*2':eval=frame:flags=lanczos,"
            f"crop={w}:{h}")


def grade_filter(name: str | None) -> str | None:
    return GRADES.get(name or "")
