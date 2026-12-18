"""Background music: RinDrow's own generated beds, or tracks from the admin's library.

Generated beds are made by code (chords, pads, a soft beat), so nobody owns them and they
can never be claimed. Moods: calm, upbeat, dramatic. Each is a seamless loop, generated
once and cached. Library tracks live in $REELFORGE_MUSIC_DIR with an index.json of
[{id, file, title, mood, credit}], uploaded by the admin (tracks they have the rights to).

The renderer loops the chosen track under the clip, fades it in and out and ducks it under
the voice (stages/render.py).
"""
from __future__ import annotations

import hashlib
import json
import os
import random
from pathlib import Path

MOODS = ("calm", "upbeat", "dramatic")
SR = 44100
LEVEL_DB = {"story": -17.0, "clips": -23.0}   # under narration / under people talking

# progressions as semitone offsets from the root (each chord 4 beats)
PROGRESSIONS = {
    "calm": [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]],       # Imaj7 vi IV V
    "upbeat": [[0, 4, 7, 12], [7, 11, 14, 19], [9, 12, 16, 21], [5, 9, 12, 17]],     # I V vi IV
    "dramatic": [[0, 3, 7, 12], [8, 12, 15, 20], [3, 7, 10, 15], [10, 14, 17, 22]],  # i VI III VII
}
TEMPO = {"calm": 72, "upbeat": 112, "dramatic": 84}
ROOT_HZ = {"calm": 130.81, "upbeat": 146.83, "dramatic": 110.0}  # C3, D3, A2


def _pad(freqs, n, rng, bright):
    import numpy as np
    t = np.arange(n) / SR
    out = np.zeros(n)
    for f in freqs:
        for det in (-0.12, 0.0, 0.12):  # three slightly detuned voices: a wide, soft pad
            ff = f * 2 ** (det / 12)
            ph = rng.uniform(0, 2 * np.pi)
            for h, amp in ((1, 1.0), (2, 0.35 * bright), (3, 0.12 * bright)):
                out += amp * np.sin(2 * np.pi * ff * h * t + ph)
    env = np.minimum(1, t / 0.6) * np.minimum(1, (t[-1] - t) / 0.8 + 0.02)
    return out * env / (len(freqs) * 3)


def generate(mood: str, out: Path, seconds: float = 32.0, seed: int = 7) -> Path:
    """A seamless instrumental loop for the mood, as a 44.1 kHz stereo WAV."""
    import numpy as np
    import soundfile as sf

    mood = mood if mood in MOODS else "calm"
    rng = random.Random(f"{mood}{seed}")
    nrng = np.random.default_rng(int(hashlib.sha1(f"{mood}{seed}".encode()).hexdigest(), 16) % 2**32)
    beat = 60.0 / TEMPO[mood]
    bar = beat * 4
    bars = max(4, int(round(seconds / bar)) // 4 * 4)
    n = int(bars * bar * SR)
    mix = np.zeros(n)
    prog = PROGRESSIONS[mood]
    root = ROOT_HZ[mood]
    bright = {"calm": 0.6, "upbeat": 1.0, "dramatic": 0.8}[mood]
    seg = int(bar * SR)
    for b in range(bars):
        chord = prog[b % len(prog)]
        freqs = [root * 2 ** (s / 12) for s in chord]
        start = b * seg
        piece = _pad(freqs, min(seg + int(0.8 * SR), n - start), rng, bright)
        mix[start:start + len(piece)] += piece * 0.55
        # bass on the root of the chord
        bt = np.arange(seg) / SR
        bass_f = freqs[0] / 2
        bass = np.sin(2 * np.pi * bass_f * bt) * np.exp(-bt / (bar * 0.7)) * (0.35 if mood != "calm" else 0.22)
        mix[start:start + len(bass)] += bass[: n - start]
        # arpeggio for upbeat/calm, a slow swell for dramatic
        if mood in ("upbeat", "calm"):
            step = beat / (2 if mood == "upbeat" else 1)
            k = 0
            while k * step < bar - 1e-6:
                f = freqs[(k * (1 if mood == "calm" else 2)) % len(freqs)] * 2
                s0 = start + int(k * step * SR)
                ln = int(min(step * 1.6, 0.9) * SR)
                tt = np.arange(ln) / SR
                note = np.sin(2 * np.pi * f * tt) * np.exp(-tt / (0.22 if mood == "upbeat" else 0.5)) * 0.16
                mix[s0:s0 + ln] += note[: max(0, n - s0)]
                k += 1
        else:
            sw = np.sin(np.linspace(0, np.pi, seg)) * 0.12
            tt = np.arange(seg) / SR
            mix[start:start + seg] += (np.sin(2 * np.pi * freqs[2] * 2 * tt) * sw)[: n - start]
    # soft beat for upbeat and dramatic
    if mood != "calm":
        nb = int(bars * 4)
        for k in range(nb):
            s0 = int(k * beat * SR)
            if mood == "upbeat" or k % 2 == 0:
                ln = int(0.25 * SR)
                tt = np.arange(ln) / SR
                kick = np.sin(2 * np.pi * (55 + 90 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 14) * (0.55 if mood == "upbeat" else 0.7)
                mix[s0:s0 + ln] += kick[: max(0, n - s0)]
            if mood == "upbeat":  # off-beat hat
                h0 = s0 + int(beat / 2 * SR)
                ln = int(0.05 * SR)
                hat = nrng.standard_normal(ln) * np.exp(-np.arange(ln) / SR * 90) * 0.05
                mix[h0:h0 + ln] += hat[: max(0, n - h0)]
    # gentle room: a few feedback echoes
    for d, g in ((0.031, 0.25), (0.053, 0.18), (0.089, 0.12)):
        sh = int(d * SR)
        mix[sh:] += mix[:-sh] * g
    # seamless loop: crossfade the tail into the head
    xf = int(0.5 * SR)
    mix[:xf] = mix[:xf] * np.linspace(0, 1, xf) + mix[-xf:] * np.linspace(1, 0, xf)
    mix = mix[:-xf]
    mix /= max(1e-6, np.max(np.abs(mix))) / 0.6
    stereo = np.stack([mix, np.roll(mix, int(0.012 * SR))], axis=1)  # a touch of width
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".part.wav")
    sf.write(str(tmp), stereo.astype("float32"), SR)
    tmp.replace(out)
    return out


def library(music_dir: str | Path | None = None) -> list[dict]:
    d = Path(music_dir or os.environ.get("REELFORGE_MUSIC_DIR", "") or "")
    if not str(d) or not (d / "index.json").exists():
        return []
    try:
        items = json.loads((d / "index.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [{**x, "path": str(d / x["file"])} for x in items if isinstance(x, dict) and x.get("file") and (d / x["file"]).exists()]


def pick(choice: str, style: str | None, key: str, cache_dir: Path) -> dict | None:
    """The track for a clip: {path, title, credit, mood} or None.

    choice: off | auto | calm | upbeat | dramatic | <library track id>. auto picks the mood
    from the story style (or calm). Library tracks of that mood come first (varied per clip
    by key), else RinDrow's generated bed for it.
    """
    if not choice or choice == "off":
        return None
    lib = library()
    hit = next((x for x in lib if x.get("id") == choice), None)
    if hit:
        return {"path": hit["path"], "title": hit.get("title"), "credit": hit.get("credit"), "mood": hit.get("mood")}
    mood = choice if choice in MOODS else {"story": "dramatic", "facts": "upbeat", "motivation": "upbeat"}.get(style or "", "calm")
    same = [x for x in lib if x.get("mood") == mood]
    if same:
        x = same[int(hashlib.sha1(key.encode()).hexdigest(), 16) % len(same)]
        return {"path": x["path"], "title": x.get("title"), "credit": x.get("credit"), "mood": mood}
    bed = Path(cache_dir) / f"bed_{mood}.wav"
    if not bed.exists():
        generate(mood, bed)
    return {"path": str(bed.resolve()), "title": f"RinDrow {mood} bed", "credit": None, "mood": mood}
