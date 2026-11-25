"""Sound effects (pure functions, unit tested).

Every sound is synthesised by FFmpeg (filtered noise, sine tones), so there are
no third-party audio files to license and nothing to download.

  off      no effects
  subtle   a soft whoosh as the hook title lands and at scene changes
  punchy   louder whooshes, plus a light pop on each new caption line

Events are spaced out (never two within MIN_GAP_S) and capped, and are mixed
under the voice after loudness normalisation so they never drown speech.
"""

from __future__ import annotations

LEVELS = {"subtle": 0.22, "punchy": 0.42}
MIN_GAP_S = {"whoosh": 1.8, "pop": 0.9}
MAX_EVENTS = 36


def plan_events(
    mode: str,
    duration: float,
    hook: bool,
    cue_starts: list[float],
    cuts: list[float],
) -> list[tuple[float, str]]:
    """[(t, kind)] sorted by time, kind in {whoosh, pop}."""
    if mode not in LEVELS or duration <= 0.3:
        return []
    events: list[tuple[float, str]] = []
    if hook:
        events.append((0.05, "whoosh"))
    for c in sorted(cuts):
        if 0.6 < c < duration - 0.4:
            events.append((max(0.0, c - 0.18), "whoosh"))  # lead in so the peak lands on the cut
    if mode == "punchy":
        for t in sorted(cue_starts):
            if 0.2 < t < duration - 0.3:
                events.append((t, "pop"))
    # Whooshes first (they win collisions), then pops fill the gaps.
    out: list[tuple[float, str]] = []
    for kind in ("whoosh", "pop"):
        last = -1e9
        for t, k in sorted(e for e in events if e[1] == kind):
            if t - last < MIN_GAP_S[kind]:
                continue
            if kind == "pop" and any(abs(t - ot) < 0.35 for ot, ok in out if ok == "whoosh"):
                continue
            out.append((round(t, 3), kind))
            last = t
    out.sort()
    return out[:MAX_EVENTS]


def source(kind: str, level: float) -> str:
    """An FFmpeg source chain (no inputs) for one sound."""
    if kind == "whoosh":
        return (f"anoisesrc=d=0.55:c=pink:r=48000:a=0.9,bandpass=f=1600:width_type=h:w=2400,"
                f"afade=t=in:d=0.22:curve=exp,afade=t=out:st=0.22:d=0.33:curve=exp,volume={level:.2f}")
    # pop: a short bright tick over a soft low thump
    return (f"sine=f=1150:d=0.06:r=48000,afade=t=out:d=0.06:curve=exp,volume={level * 0.8:.2f}")


def filter_parts(events: list[tuple[float, str]], level: float) -> tuple[list[str], list[str]]:
    """Filtergraph statements + their output labels for the given events."""
    parts, labels = [], []
    for i, (t, kind) in enumerate(events):
        ms = int(round(t * 1000))
        label = f"[sx{i}]"
        parts.append(f"{source(kind, level)},adelay={ms}:all=1,"
                     f"aformat=sample_rates=48000:channel_layouts=stereo{label}")
        labels.append(label)
    return parts, labels
