"""Smart layouts: the frame changes as the conversation moves (pure planning, unit tested).

Per shot (between scene cuts), and every few seconds inside long shots, pick:

  solo      one speaker fills the frame (the tracked crop)
  duo       two people stacked, the one talking on top
  reaction  the speaker on top, a listener's reaction below (one person does
            nearly all the talking while another is on screen)
  context   the wide shot in the top third, the active speaker below
            (three or more people in the room)
  trio      the wide shot on top, two faces below (a group moment with two voices)

"auto" mixes them: in long shots it alternates between the layouts that fit,
so a clip never sits on one frame for too long. A lock ("duo", "context",
"trio") uses that layout wherever the people for it are on screen.
Borders between panels: none, a thin line, or a gap.
"""

from __future__ import annotations

from ..schemas import Panel

LAYOUTS = ("auto", "solo", "duo", "reaction", "context", "trio")
BORDERS = ("none", "line", "gap")
MIN_HOLD_S = 2.5       # never switch layouts faster than this
VARY_EVERY_S = 7.0     # in auto, long shots change layout about this often
SNAP_WINDOW_S = 2.0    # pull a layout switch up to this far onto a sentence boundary
GAP_PX_FRAC = 0.008    # gap border, as a share of the output height
_HEAD_SCALE = 3.4
MAX_UPSCALE = 2.0   # a panel's source window is at least 1/2 of its on-screen size
_FACE_Y = 0.40
_SPEAK_MIN = 1.6       # mouth-motion level that counts as talking (as in reframe)


def _even(n: float) -> int:
    return max(2, int(round(n)) // 2 * 2)


def _face_panel(person: dict, src_w: int, src_h: int, dx: int, dy: int, dw: int, dh: int) -> Panel:
    par = dw / dh
    ch = min(src_h, _even(person["h"] * _HEAD_SCALE))
    # Never enlarge a face panel more than MAX_UPSCALE times: past that, a
    # 720p source turns soft. Frame a little wider instead (more shoulders).
    ch = max(ch, min(src_h, _even(dh / MAX_UPSCALE)))
    cw = _even(ch * par)
    if cw > src_w:
        cw = _even(src_w)
        ch = min(src_h, _even(cw / par))
    sx = max(0, min(_even(person["cx"] - cw / 2), src_w - cw))
    sy = max(0, min(_even(person["cy"] - ch * _FACE_Y), src_h - ch))
    return Panel(sx=sx, sy=sy, sw=cw, sh=ch, dx=dx, dy=dy, dw=dw, dh=dh)


def _wide_panel(src_w: int, src_h: int, out_w: int, h: int) -> Panel:
    """The whole room, cropped to the top band's shape (keeps everyone if it can)."""
    par = out_w / h
    if src_w / src_h > par:   # source is wider than the band: trim the sides
        sw = _even(src_h * par)
        return Panel(sx=_even((src_w - sw) / 2), sy=0, sw=sw, sh=_even(src_h), dx=0, dy=0, dw=out_w, dh=h)
    sh = _even(src_w / par)
    return Panel(sx=0, sy=_even((src_h - sh) / 2), sw=_even(src_w), sh=sh, dx=0, dy=0, dw=out_w, dh=h)


def panels_for(layout: str, people: list[dict], src_w: int, src_h: int, out_w: int, out_h: int,
               border: str = "none") -> list[Panel]:
    """Panels for one layout. people: the ones to show, most important first."""
    gap = _even(out_h * GAP_PX_FRAC) if border == "gap" else 0
    W, H = _even(out_w), _even(out_h)
    if layout in ("duo", "reaction") and len(people) >= 2:
        h = _even(H / 2)
        return [_face_panel(people[0], src_w, src_h, 0, 0, W, h - gap // 2),
                _face_panel(people[1], src_w, src_h, 0, h + gap // 2, W, H - h - gap // 2)]
    if layout in ("context", "trio") and people:
        top = min(_even(W * src_h / src_w), _even(H * 0.36))
        top = max(top, _even(H * 0.28))
        panels = [_wide_panel(src_w, src_h, W, top - gap // 2)]
        if layout == "trio" and len(people) >= 2:
            rest = H - top
            h = _even(rest / 2)
            panels.append(_face_panel(people[0], src_w, src_h, 0, top + gap // 2, W, h - gap))
            panels.append(_face_panel(people[1], src_w, src_h, 0, top + h + gap // 2, W, rest - h - gap // 2))
        else:
            panels.append(_face_panel(people[0], src_w, src_h, 0, top + gap // 2, W, H - top - gap // 2))
        return panels
    return []   # solo: the tracked crop


def _talker_counts(people: list[dict], samples: list[list], src_w: int, gap: float) -> list[int]:
    """How many samples each person was the clear talker in."""
    counts = [0] * len(people)
    for faces in samples:
        best = max(faces, key=lambda f: f.activity, default=None)
        if best is None or best.activity < _SPEAK_MIN:
            continue
        for k, p in enumerate(people):
            if abs(best.cx - p["cx"]) <= gap:
                counts[k] += 1
                break
    return counts


def _median(v: list[float]) -> float:
    v = sorted(v)
    return v[len(v) // 2] if v else 0.0


def _snap(want: float, boundaries: list[float], lo: float, hi: float) -> float:
    """Nearest sentence boundary to `want` within SNAP_WINDOW_S and inside
    [lo, hi]; `want` itself if none is close (so auto still varies when no
    boundary lands nearby). Keeps layout switches on sentence breaks, never
    mid-phrase (ROADMAP: switch only at a scene cut or a sentence boundary)."""
    best, best_d = want, SNAP_WINDOW_S
    for b in boundaries:
        if b < lo or b > hi:
            continue
        d = abs(b - want)
        if d < best_d:
            best, best_d = b, d
    return best


def _local_people(shot: list[list], gap: float, min_n: float) -> list[dict]:
    """Group a stretch's face detections by horizontal position into people."""
    dets = sorted((f.cx, f.cy, f.h, f.w) for faces in shot for f in faces)
    if not dets:
        return []
    groups = [[dets[0]]]
    for d in dets[1:]:
        if d[0] - groups[-1][-1][0] <= gap:
            groups[-1].append(d)
        else:
            groups.append([d])
    people = [{"cx": _median([d[0] for d in g]), "cy": _median([d[1] for d in g]),
               "h": _median([d[2] for d in g]), "w": _median([d[3] for d in g]), "n": len(g)} for g in groups]
    return sorted((p for p in people if p["n"] >= max(2, min_n)), key=lambda p: p["n"], reverse=True)


def choose(present: list[dict], talks: list[int], lock: str, flip: bool, strict: bool = True) -> tuple[str, list[dict]]:
    """Layout for one stretch. present: people on screen (most present first);
    talks: talker counts in the same order; flip alternates choices for variety."""
    order = sorted(range(len(present)), key=lambda k: talks[k], reverse=True)
    ranked = [present[k] for k in order]
    total = sum(talks) or 1
    lead = talks[order[0]] / total if present else 0
    n = len(present)
    fits = ["solo"]
    if n >= 2:
        fits.append("reaction" if lead >= 0.8 else "duo")
    if n >= 3:
        fits.append("context")
        two_voices = sum(1 for t in talks if t / total >= 0.2) >= 2
        if two_voices:
            fits.append("trio")
    if lock != "auto" and strict:   # "stay on this layout": wherever its people are on screen
        if lock == "solo" or n < 2:
            return "solo", ranked
        return lock, ranked
    if lock != "auto":   # preferred: used when it suits the moment, mixed with others for pace
        suits = lock in fits or (lock in ("duo", "reaction") and n >= 2) or (lock == "trio" and n >= 3)
        if suits and not flip:
            return lock, ranked
    # auto: the richest layout that fits, alternating with the next one in long shots
    pick = fits[-1] if not flip or len(fits) < 2 else fits[-2]
    if pick == "solo" and len(fits) > 1 and not flip:
        pick = fits[1]
    return pick, ranked


def plan_smart(times: list[float], samples: list[list], people: list[dict], cuts: list[float],
               duration: float, src_w: int, src_h: int, out_w: int, out_h: int,
               lock: str = "auto", border: str = "none", cluster_gap: float = 0.12, strict: bool = True,
               boundaries: list[float] | None = None):
    """[(start, end, layout, panels)] in clip time; solo stretches are left out
    (the tracked crop shows there). `boundaries` are sentence/pause times (clip
    seconds): when a long shot is split so auto can vary, each internal switch
    is pulled onto the nearest boundary, so layouts never change mid-sentence."""
    if out_h <= out_w or not people or len(times) < 2:
        return []
    gap = cluster_gap * src_w
    bounds = [0.0, *sorted(c for c in cuts if 0 < c < duration), duration]
    bset = sorted(b for b in (boundaries or []) if 0 < b < duration)
    # long shots are cut into stretches so auto can vary; the cuts land on
    # sentence boundaries where one is close (else on the even time mark)
    stretches = []
    for s0, s1 in zip(bounds, bounds[1:]):
        n = max(1, int((s1 - s0) // VARY_EVERY_S)) if (lock == "auto" or not strict) else 1
        if n <= 1:
            stretches.append((s0, s1))
            continue
        edges = [s0]
        for k in range(1, n):
            want = s0 + k * (s1 - s0) / n
            cut = _snap(want, bset, edges[-1] + MIN_HOLD_S, s1 - MIN_HOLD_S)
            if cut > edges[-1]:
                edges.append(cut)
        edges.append(s1)
        stretches += list(zip(edges, edges[1:]))
    out = []
    flip = False
    for s0, s1 in stretches:
        if s1 - s0 < 0.5:
            continue
        shot = [faces for t, faces in zip(times, samples) if s0 <= t < s1]
        if not shot:
            continue
        # people positions from THIS stretch's frames: in a multi-camera edit each
        # shot frames people differently, so clip-wide averages land off-face
        present = _local_people(shot, gap, 0.4 * len(shot))
        talks = _talker_counts(present, shot, src_w, gap)
        layout, ranked = choose(present, talks, lock, flip, strict)
        flip = not flip
        panels = panels_for(layout, ranked, src_w, src_h, out_w, out_h, border)
        if not panels:
            layout = "solo"
        if out and out[-1][2] == layout and abs(out[-1][1] - s0) < 1e-6 and out[-1][3] == panels:
            out[-1] = (out[-1][0], s1, layout, panels)
        else:
            out.append((s0, s1, layout, panels))
    # hold: absorb too-short stretches into the previous one
    held = []
    for seg in out:
        if held and seg[1] - seg[0] < MIN_HOLD_S:
            p = held[-1]
            held[-1] = (p[0], seg[1], p[2], p[3])
        else:
            held.append(seg)
    return [(round(a, 3), round(b, 3), lay, pan) for a, b, lay, pan in held if lay != "solo"]
