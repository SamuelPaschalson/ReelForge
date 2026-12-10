"""Pace Tightener: find the bits of speech that slow a clip down without adding anything.

  * filler words the transcript kept ("um", "uh", "erm", "hmm")
  * stutters: a word said twice in a row ("I I think"), or a quick restart of two
    words ("it was it was"); three or more repeats are left alone, since that is
    usually emphasis or lyrics ("go go go")

Whisper often leaves "um" and "uh" out of the transcript; those sit in the pauses,
which smart cuts already tightens. Guessing them from the audio alone was tested on
real footage and missed most while risking real words, so it is not done.

Returns source-time ranges to cut. smartcut.plan_timeline merges them with its
pause decisions and the clip is rebuilt once, so captions stay in sync.
"""

from __future__ import annotations

import re

FILLERS = {"um", "umm", "uh", "uhh", "uhm", "erm", "er", "err", "hmm", "hm", "mm", "mmm", "ah", "ahh", "eh"}
STUTTER_GAP_S = 0.35     # the two copies follow each other this closely
STUTTER_WORD_S = 0.5     # a stuttered first copy is short
BREATH_S = 0.06          # left before the next word after a cut



def _norm(t: str) -> str:
    return re.sub(r"[^\w']", "", (t or "").lower())


def word_cuts(ws: list) -> list[tuple[float, float, str]]:
    """Filler words and stutters in the transcript: [(src_start, src_end, why)]."""
    toks = [_norm(w.text) for w in ws]
    cuts: list[tuple[float, float, str]] = []
    drop: set[int] = set()
    for i, t in enumerate(toks):
        if t in FILLERS:
            drop.add(i)
    i = 0
    while i < len(ws) - 1:
        # one-word stutter, but not a run of three or more
        if (toks[i] and toks[i] == toks[i + 1] and toks[i] not in FILLERS
                and not (i + 2 < len(toks) and toks[i + 2] == toks[i])
                and not (i > 0 and toks[i - 1] == toks[i])
                and ws[i + 1].start - ws[i].end <= STUTTER_GAP_S
                and ws[i].end - ws[i].start <= STUTTER_WORD_S):
            drop.add(i)
            i += 2
            continue
        # two-word restart: "it was it was going"
        if (i + 3 < len(ws) and toks[i] and toks[i:i + 2] == toks[i + 2:i + 4]
                and not (i + 5 < len(toks) and toks[i + 4:i + 6] == toks[i:i + 2])
                and ws[i + 2].start - ws[i + 1].end <= STUTTER_GAP_S
                and ws[i + 1].end - ws[i].start <= 2 * STUTTER_WORD_S):
            drop.update({i, i + 1})
            i += 4
            continue
        i += 1
    # contiguous dropped words become one cut that runs up to the next kept word
    run: list[int] = []
    for i in sorted(drop) + [None]:
        if run and (i is None or i != run[-1] + 1):
            a = ws[run[0]].start
            nxt = run[-1] + 1
            b = ws[nxt].start - BREATH_S if nxt < len(ws) else ws[run[-1]].end
            b = max(b, ws[run[-1]].end)
            why = "filler" if all(toks[k] in FILLERS for k in run) else "stutter"
            if b - a > 0.05:
                cuts.append((a, b, why))
            run = []
        if i is not None:
            run.append(i)
    return cuts


