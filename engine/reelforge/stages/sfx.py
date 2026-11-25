"""Sound effects (pure functions, unit tested).

Sounds come from a small bank of files (assets/sfx/<kind>.flac), rendered
once from FFmpeg synthesis by `reelforge sfx-bank`: no third-party audio to
license. Drop a licensed pack into the same folder (same names) to swap them;
if a file is missing the sound is synthesised on the fly instead.

Modes (automatic placement):
  off      no effects
  subtle   a soft whoosh as the hook lands and at scene changes, and a low
           boom under the one or two lines the speaker hits hardest
  punchy   louder; the strongest moment gets "intensify" (a riser building
           into a boom, with a quick zoom-in on the picture), other strong
           moments a boom, plus a light pop on new caption lines

Manual: a clip's edits can list its own sounds ({"t": source seconds,
"kind": ...}), which replace the automatic ones for that clip.

Events are spaced out, capped, and mixed under the voice after loudness
normalisation so they never drown speech.
"""

from __future__ import annotations

import re
from pathlib import Path

LEVELS = {"subtle": 0.30, "punchy": 0.55}
MANUAL_LEVEL = 0.45          # hand-placed sounds when the project's mode is off
MIN_GAP_S = {"whoosh": 1.8, "pop": 0.9}
MAX_EVENTS = 36
INTENSIFY_LEAD_S = 1.15      # the riser ends exactly on the moment
ZOOM_S = 0.7                 # length of the punch-in

BANK_DIR = Path(__file__).resolve().parent.parent / "assets" / "sfx"

# kind -> (label for the UI, FFmpeg synthesis chain, relative gain)
# aevalsrc expressions: t = seconds. Every chain is mono 48 kHz.
_SR = "s=48000"
SOUNDS: dict[str, tuple[str, str, float]] = {
    "whoosh": ("Whoosh",
               "anoisesrc=d=0.55:c=pink:r=48000:a=0.9,bandpass=f=1600:width_type=h:w=2400,"
               "afade=t=in:d=0.22:curve=exp,afade=t=out:st=0.22:d=0.33:curve=exp", 1.0),
    "swoosh": ("Swoosh",
               "anoisesrc=d=0.32:c=white:r=48000:a=0.8,highpass=f=1200,lowpass=f=7000,"
               "afade=t=in:d=0.12:curve=exp,afade=t=out:st=0.12:d=0.2:curve=exp", 0.8),
    "pop": ("Pop",
            f"aevalsrc='exp(-55*t)*sin(2*PI*1150*t)+0.6*exp(-30*t)*sin(2*PI*180*t)':d=0.12:{_SR}", 0.8),
    "riser": ("Riser",
              f"aevalsrc='pow(t/1.15,2.2)*(0.55*sin(2*PI*(160*t+330*t*t))+0.35*(random(0)*2-1))':d=1.15:{_SR},"
              "highpass=f=120,afade=t=out:st=1.08:d=0.07", 0.85),
    "boom": ("Boom",
             f"aevalsrc='exp(-3.2*t)*sin(2*PI*(52*t+9*(1-exp(-10*t))))+0.5*exp(-45*t)*(random(1)*2-1)':d=1.1:{_SR},"
             "lowpass=f=1800", 1.5),
    "bass": ("Bass drop",
             f"aevalsrc='min(1,t*40)*exp(-1.5*t)*sin(2*PI*(38*t+40*(1-exp(-3*t))))':d=1.4:{_SR},"
             "lowpass=f=400", 1.6),
    "ding": ("Ding",
             f"aevalsrc='exp(-4*t)*(sin(2*PI*1318*t)+0.5*sin(2*PI*2636*t)+0.25*sin(2*PI*3960*t))/1.75':d=1.0:{_SR}", 0.6),
    "impact": ("Impact",
               f"aevalsrc='exp(-7*t)*sin(2*PI*(70*t+6*(1-exp(-14*t))))+0.8*exp(-25*t)*(random(2)*2-1)':d=0.6:{_SR},"
               "lowpass=f=4000", 1.3),
}
# "intensify" is a combo (riser into a boom + zoom), not a single sound.
KINDS = list(SOUNDS) + ["intensify"]
LABELS = {k: v[0] for k, v in SOUNDS.items()} | {"intensify": "Intensify"}

# Words that usually carry the punch of a line.
_PUNCH = re.compile(
    r"^(never|always|crazy|insane|wow|listen|truth|secret|money|million|billion|"
    r"nobody|everybody|everything|nothing|biggest|worst|best|stop|why|seriously|"
    r"exactly|literally|actually|boom|shocking|wrong|mistake|free)$", re.I)


def bank_path(kind: str) -> Path:
    return BANK_DIR / f"{kind}.flac"


def emphasis_moments(
    words: list[tuple[float, float, str]],
    loudness: list[float],
    duration: float,
    max_n: int | None = None,
    min_gap: float = 5.0,
) -> list[tuple[float, float]]:
    """The moments a speaker hits hardest: [(t, strength)], strongest first.

    words: (start, end, text) in clip time; loudness: RMS (dB) under each word.
    A word stands out when it is loud for this clip (z-score) and gets a bonus
    for punch words, numbers and exclamations. Never in the first 1.5 s (the
    hook has its own sound) or the last 0.8 s; spaced at least `min_gap` apart.
    """
    if not words or len(words) != len(loudness) or duration < 4:
        return []
    vals = sorted(loudness)
    med = vals[len(vals) // 2]
    spread = (vals[int(len(vals) * 0.9)] - vals[int(len(vals) * 0.1)]) / 2.56 or 1.0
    scored = []
    for (s, e, text), db in zip(words, loudness):
        if s < 1.5 or s > duration - 0.8:
            continue
        clean = re.sub(r"[^\w$%]", "", text)
        z = (db - med) / spread
        bonus = (0.8 if _PUNCH.match(clean) else 0) + (0.5 if re.search(r"\d|\$|%", clean) else 0) \
            + (0.6 if text.rstrip().endswith("!") else 0) + (0.2 if len(clean) >= 7 else 0)
        score = z + bonus
        if score >= 1.3:
            scored.append((score, s))
    n = max_n if max_n is not None else max(1, min(4, int(duration // 15) + 1))
    out: list[tuple[float, float]] = []
    for score, t in sorted(scored, reverse=True):
        if all(abs(t - o) >= min_gap for o, _ in out):
            out.append((round(t, 3), round(score, 2)))
        if len(out) >= n:
            break
    return out


def plan_events(
    mode: str,
    duration: float,
    hook: bool,
    cue_starts: list[float],
    cuts: list[float],
    emphasis: list[tuple[float, float]] | None = None,
) -> list[tuple[float, str]]:
    """[(t, kind)] sorted by time. emphasis = emphasis_moments(...) (strongest first)."""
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
    # Big moments win collisions: they go in first and block nearby small sounds.
    big: list[tuple[float, str]] = []
    for i, (t, _) in enumerate((emphasis or [])[: (3 if mode == "punchy" else 2)]):
        kind = "intensify" if (mode == "punchy" and i == 0 and t >= INTENSIFY_LEAD_S) else "boom"
        big.append((round(t, 3), kind))
    out: list[tuple[float, str]] = list(big)
    for kind in ("whoosh", "pop"):
        last = -1e9
        for t, k in sorted(e for e in events if e[1] == kind):
            if t - last < MIN_GAP_S[kind]:
                continue
            if kind == "pop" and any(abs(t - ot) < 0.35 for ot, ok in out if ok == "whoosh"):
                continue
            if any(-1.3 < t - bt < 0.8 for bt, _ in big):  # leave the big moments clean
                continue
            out.append((round(t, 3), kind))
            last = t
    out.sort()
    return out[:MAX_EVENTS]


def manual_events(items: list, clip_in: float, duration: float) -> list[tuple[float, str]]:
    """Hand-placed sounds from a clip's edits (source time) -> clip-time events."""
    out = []
    for it in items or []:
        try:
            t = float(it["t"]) - clip_in
            kind = str(it["kind"])
        except (KeyError, TypeError, ValueError):
            continue
        if kind in KINDS and 0 <= t < duration - 0.05:
            out.append((round(t, 3), kind))
    return sorted(out)[:MAX_EVENTS]


def zoom_moments(events: list[tuple[float, str]]) -> list[float]:
    return [t for t, k in events if k == "intensify"]


def zoom_filter(moments: list[float], w: int, h: int) -> str:
    """A quick punch-in (about 12%) at each moment that eases back out."""
    bumps = "+".join(f"0.12*between(it,{m:.3f},{m + ZOOM_S:.3f})*exp(-5*(it-{m:.3f}))" for m in moments)
    return (f"zoompan=z='1+{bumps}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
            f":d=1:s={w}x{h}:fps=30")


def _expand(events: list[tuple[float, str]]) -> list[tuple[float, str, float]]:
    """Combos -> single sounds: (start, kind, skip-into-the-sound seconds)."""
    out = []
    for t, kind in events:
        if kind == "intensify":
            start = t - INTENSIFY_LEAD_S
            out.append((max(0.0, start), "riser", max(0.0, -start)))
            out.append((t, "boom", 0.0))
        elif kind in SOUNDS:
            out.append((t, kind, 0.0))
    return out


def needed_kinds(events: list[tuple[float, str]]) -> list[str]:
    """Bank files a render needs as inputs (only those that exist)."""
    kinds = sorted({k for _, k, _ in _expand(events)})
    return [k for k in kinds if bank_path(k).exists()]


def filter_parts(
    events: list[tuple[float, str]], level: float, inputs: dict[str, int] | None = None,
) -> tuple[list[str], list[str]]:
    """Filtergraph statements + their output labels for the given events.

    inputs: kind -> FFmpeg input index of its bank file; kinds without one are
    synthesised in the graph.
    """
    inputs = inputs or {}
    parts, labels = [], []
    singles = _expand(events)
    uses: dict[str, list[int]] = {}
    for i, (_, kind, _) in enumerate(singles):
        uses.setdefault(kind, []).append(i)
    src_label: dict[int, str] = {}
    for kind, idxs in uses.items():
        if kind in inputs:
            outs = "".join(f"[sb{i}]" for i in idxs)
            parts.append(f"[{inputs[kind]}:a]asplit={len(idxs)}{outs}" if len(idxs) > 1
                         else f"[{inputs[kind]}:a]anull{outs}")
            for i in idxs:
                src_label[i] = f"[sb{i}]"
    for i, (t, kind, skip) in enumerate(singles):
        _, synth, gain = SOUNDS[kind]
        head = src_label.get(i, "")
        chain = "" if head else synth + ","
        trim = f"atrim=start={skip:.3f},asetpts=PTS-STARTPTS," if skip > 0 else ""
        label = f"[sx{i}]"
        parts.append(f"{head}{chain}{trim}volume={level * gain:.2f},adelay={int(round(t * 1000))}:all=1,"
                     f"aformat=sample_rates=48000:channel_layouts=stereo{label}")
        labels.append(label)
    return parts, labels


def build_bank(ffmpeg: str, out_dir: Path | None = None, kinds: list[str] | None = None) -> list[Path]:
    """Render the sound bank to FLAC, each peak-normalised to -1 dBFS."""
    import subprocess

    out_dir = out_dir or BANK_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    made = []
    for kind in kinds or list(SOUNDS):
        _, synth, _ = SOUNDS[kind]
        probe = subprocess.run([ffmpeg, "-hide_banner", "-nostats", "-f", "lavfi", "-i", synth,
                                "-af", "volumedetect", "-f", "null", "-"],
                               capture_output=True, text=True, encoding="utf-8", errors="replace")
        m = re.search(r"max_volume:\s*(-?[\d.]+) dB", probe.stderr)
        gain = -1.0 - float(m.group(1)) if m else 0.0
        out = out_dir / f"{kind}.flac"
        proc = subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", synth,
                               "-af", f"volume={gain:.2f}dB", "-ac", "1", "-ar", "48000",
                               "-sample_fmt", "s16", str(out)],
                              capture_output=True, text=True, encoding="utf-8", errors="replace")
        if proc.returncode != 0:
            raise RuntimeError(f"could not render {kind}: {proc.stderr.strip()[-400:]}")
        made.append(out)
    return made
