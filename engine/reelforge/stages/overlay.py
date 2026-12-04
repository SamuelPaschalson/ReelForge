"""Brand kit overlays (Pro): a "now playing" card, stickers and an outro card.

All of it is drawn by FFmpeg at render time, so nothing is pre-rendered:

  now playing  live audio bars (the clip's own sound, cut into thin bars over
               a dotted baseline), a title, a progress line, an optional
               subtitle and optional player buttons. The text and buttons are
               an ASS layer (libass), drawn under the captions.
  stickers     images or animated GIFs (they keep looping) in one of nine
               spots, always or only at the start / end
  outro        an end card (image or GIF) appended after the clip, over a
               solid colour, with a short fade in and silence underneath
"""

from __future__ import annotations

from pathlib import Path

from ..schemas import NowPlaying, Outro, Sticker

STICKER_EDGE = 0.045        # margin from the frame edge, as a share of the width
SHOW_WINDOW_S = 5.0         # "start" / "end" stickers are on screen this long


# ------------------------------------------------------------------ geometry
def card_box(np: NowPlaying, W: int, H: int) -> dict:
    """Where each part of the now-playing card sits (pixels)."""
    portrait = H > W
    bw = int(W * (0.62 if portrait else 0.42)) // 2 * 2
    bh = int(H * (0.065 if portrait else 0.11)) // 2 * 2
    cy = int(max(0.18, min(0.82, np.y)) * H)
    bars_y = cy - bh - int(0.012 * H)
    return {
        "bars": (int((W - bw) / 2) // 2 * 2, bars_y // 2 * 2, bw, bh),
        "title_y": cy + int(0.004 * H),
        "line": (int(W * 0.25), cy + int(0.045 * H), int(W * 0.5), max(4, H // 480)),
        "sub_y": cy + int(0.058 * H),
        "controls_y": cy + int(0.12 * H),
        "title_px": int(0.026 * H if portrait else 0.05 * H),
        "sub_px": int(0.017 * H if portrait else 0.032 * H),
    }


def sticker_xy(position: str, W: int) -> tuple[str, str]:
    """Overlay x/y expressions for one of nine spots (w/h = the sticker's size)."""
    m = int(STICKER_EDGE * W)
    col = {"l": str(m), "c": "(W-w)/2", "r": f"W-w-{m}"}
    row = {"t": str(int(m * 2.2)), "m": "(H-h)/2", "b": f"H-h-{int(m * 4.5)}"}
    pos = {"tl": "tl", "tc": "tc", "tr": "tr", "ml": "ml", "c": "mc", "mr": "mr", "bl": "bl", "bc": "bc", "br": "br"}
    code = pos.get(position, "br")
    return col[code[1] if code[1] in col else "c"], row[code[0]]


def sticker_enable(show: str, dur: float) -> str | None:
    if show == "start":
        return f"lte(t,{min(dur, SHOW_WINDOW_S):.3f})"
    if show == "end":
        return f"gte(t,{max(0.0, dur - SHOW_WINDOW_S):.3f})"
    return None


def input_args(path: str) -> list[str]:
    """FFmpeg input options so a still image or a GIF lasts the whole clip."""
    if Path(path).suffix.lower() == ".gif":
        return ["-ignore_loop", "0", "-i", path]
    return ["-loop", "1", "-framerate", "30", "-i", path]


# ------------------------------------------------------------------ filters
def bars_parts(audio_in: str, np: NowPlaying, W: int, H: int, dur: float) -> tuple[list[str], str, tuple[int, int]]:
    """Statements drawing the live bars; returns (parts, label, (x, y))."""
    x, y, w, h = card_box(np, W, H)["bars"]
    base = max(4, h // 18) // 2 * 2
    pitch, gap = max(10, w // 30), max(6, int(w // 30 * 0.62))
    d = f"{dur:.3f}"
    parts = [
        f"{audio_in}showfreqs=s={w}x{h}:mode=bar:ascale=log:fscale=log:win_size=128:averaging=3:colors=white,"
        f"format=gray,trim=duration={d}[npf]",
        f"color=c=black:s={w}x{h}:r=30:d={d},format=gray,drawbox=x=0:y={h - base}:w={w}:h={base}:color=white:t=fill[npb]",
        "[npf][npb]blend=all_mode=lighten:shortest=1[npl]",
        f"color=c=white:s={w}x{h}:r=30:d={d},format=gray,drawgrid=w={pitch}:h={h * 40}:t={gap}:c=black:y={h * 20}[nps]",
        "[npl][nps]blend=all_mode=multiply:shortest=1[npm]",
        f"color=c=0x{np.color}:s={w}x{h}:r=30:d={d},format=rgba[npc]",
        "[npc][npm]alphamerge[npbars]",
    ]
    return parts, "[npbars]", (x, y)


def progress_line_parts(current: str, np: NowPlaying, W: int, H: int, dur: float) -> tuple[list[str], str]:
    """A thin track whose fill grows with the clip. The track is cut from the
    picture itself, so the moving fill can never spill outside it."""
    lx, ly, lw, lh = card_box(np, W, H)["line"]
    d = f"{dur:.3f}"
    return [
        f"{current}split=2[npm0][npm1]",
        f"[npm1]crop={lw}:{lh}:{lx}:{ly},drawbox=x=0:y=0:w=iw:h=ih:color=0x{np.color}@0.35:t=fill[nptr]",
        f"color=c=0x{np.color}:s={lw}x{lh}:r=30:d={d}[npfill]",
        f"[nptr][npfill]overlay=x='-w+W*t/{d}':y=0:shortest=1[npln]",
        f"[npm0][npln]overlay={lx}:{ly}[npo]",
    ], "[npo]"


def now_playing_ass(np: NowPlaying, W: int, H: int, dur: float, path: Path, font: str = "Arial") -> Path:
    """Title, subtitle and (optional) player buttons as an ASS layer."""
    box = card_box(np, W, H)
    col = "&H00" + np.color[4:6] + np.color[2:4] + np.color[0:2]
    dim = "&H55" + np.color[4:6] + np.color[2:4] + np.color[0:2]

    def esc(s: str) -> str:
        return s.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ").strip()

    end = _ts(dur + 0.05)
    lines = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}",
        "WrapStyle: 2", "ScaledBorderAndShadow: yes", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, "
        "Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, "
        "MarginL, MarginR, MarginV, Encoding",
        f"Style: NPTitle,{font},{box['title_px']},{col},&H000000FF,&H64000000,&H96000000,-1,0,0,0,100,100,"
        f"{max(1, box['title_px'] // 12)},0,1,2,3,8,40,40,0,1",
        f"Style: NPSub,{font},{box['sub_px']},{dim},&H000000FF,&H64000000,&H96000000,0,0,0,0,100,100,"
        f"{max(1, box['sub_px'] // 14)},0,1,1.5,2,8,40,40,0,1",
        f"Style: NPIcon,{font},20,{col},&H000000FF,&H64000000,&H96000000,0,0,0,0,100,100,0,0,1,0,3,7,0,0,0,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        f"Dialogue: 1,0:00:00.00,{end},NPTitle,,0,0,0,,{{\\an8\\pos({W // 2},{box['title_y']})}}{esc(np.title).upper()}",
    ]
    if np.subtitle:
        lines.append(f"Dialogue: 1,0:00:00.00,{end},NPSub,,0,0,0,,"
                     f"{{\\an8\\pos({W // 2},{box['sub_y']})}}{esc(np.subtitle)}")
    if np.controls:
        lines += _controls(W, box["controls_y"], end, H)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def _controls(W: int, cy: int, end: str, H: int) -> list[str]:
    """Previous / pause / next buttons: ringed circles with vector glyphs."""
    r = int(0.032 * H)
    gap = int(r * 3.1)
    out = []
    for i, glyph in enumerate(("prev", "pause", "next")):
        cx = W // 2 + (i - 1) * gap
        rr = int(r * (1.25 if glyph == "pause" else 1.0))
        ring = _circle(rr)
        inner = _circle(rr - max(3, rr // 9))
        out.append(f"Dialogue: 2,0:00:00.00,{end},NPIcon,,0,0,0,,"
                   f"{{\\an7\\pos({cx - rr},{cy - rr})\\1a&HA0&\\bord0\\p1}}{ring}{{\\p0}}")
        out.append(f"Dialogue: 2,0:00:00.00,{end},NPIcon,,0,0,0,,"
                   f"{{\\an7\\pos({cx - rr + (rr - (rr - max(3, rr // 9)))},{cy - rr + (rr - (rr - max(3, rr // 9)))})"
                   f"\\1a&HD8&\\bord0\\p1}}{inner}{{\\p0}}")
        g = int(rr * 0.42)
        if glyph == "pause":
            bw = max(4, g // 2)
            shape = (f"m {-g // 2 - bw // 2} {-g} l {-g // 2 + bw // 2} {-g} l {-g // 2 + bw // 2} {g} l {-g // 2 - bw // 2} {g} "
                     f"m {g // 2 - bw // 2} {-g} l {g // 2 + bw // 2} {-g} l {g // 2 + bw // 2} {g} l {g // 2 - bw // 2} {g}")
        else:
            s = 1 if glyph == "next" else -1
            bw = max(3, g // 4)
            shape = (f"m {-s * g} {-g} l {s * g // 3} 0 l {-s * g} {g} "
                     f"m {s * g // 3} {-g} l {s * g // 3 + s * bw} {-g} l {s * g // 3 + s * bw} {g} l {s * g // 3} {g}")
        out.append(f"Dialogue: 3,0:00:00.00,{end},NPIcon,,0,0,0,,"
                   f"{{\\an7\\pos({cx},{cy})\\bord0\\p1}}{shape}{{\\p0}}")
    return out


def _circle(r: int) -> str:
    """An ASS vector circle of radius r with its top-left at (0, 0)."""
    k = int(r * 0.5523)
    return (f"m {r} 0 b {r + k} 0 {2 * r} {r - k} {2 * r} {r} b {2 * r} {r + k} {r + k} {2 * r} {r} {2 * r} "
            f"b {r - k} {2 * r} 0 {r + k} 0 {r} b 0 {r - k} {r - k} 0 {r} 0")


def _ts(s: float) -> str:
    s = max(0.0, s)
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{sec:05.2f}"


def outro_parts(outro: Outro, idx: int, W: int, H: int) -> list[str]:
    """[ov]/[oa]: the end card over a solid colour, fading in, with silence."""
    d = f"{max(0.5, outro.seconds):.3f}"
    return [
        f"color=c=0x{outro.bg}:s={W}x{H}:r=30:d={d}[obg]",
        f"[{idx}:v]scale={int(W * 0.86)}:{int(H * 0.86)}:force_original_aspect_ratio=decrease,format=rgba[ofg]",
        f"[obg][ofg]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p,setsar=1,fade=t=in:st=0:d=0.3,"
        f"trim=duration={d}[ov]",
        f"anullsrc=r=48000:cl=stereo,atrim=duration={d}[oa]",
    ]


# ------------------------------------------------------------------ text added in the editor
TEXT_POS = {"top": 0.14, "middle": 0.5, "bottom": 0.78}


def clip_texts(items, clip_in: float, duration: float) -> list[dict]:
    """Editor text items (source time) -> clip time, validated and capped at 10."""
    out = []
    for it in (items or [])[:10]:
        if not isinstance(it, dict):
            continue
        text = str(it.get("text") or "").replace("\\", "/").replace("{", "(").replace("}", ")").strip()[:80]
        try:
            a, b = float(it.get("start")) - clip_in, float(it.get("end")) - clip_in
        except (TypeError, ValueError):
            continue
        a, b = max(0.0, a), min(duration, b)
        if not text or b - a < 0.2:
            continue
        out.append({"text": text, "start": round(a, 3), "end": round(b, 3),
                    "pos": it.get("pos") if it.get("pos") in TEXT_POS else "top",
                    "style": it.get("style") if it.get("style") in ("bold", "box") else "bold"})
    return out


def append_texts(ass_path: Path, texts: list[dict], W: int, H: int, font: str = "Arial") -> None:
    """Add the editor's text lines to a clip's ASS file (drawn above captions)."""
    s = ass_path.read_text(encoding="utf-8")
    px = int(0.045 * H if H >= W else 0.07 * H)
    margin = int(0.06 * W)
    styles = (f"Style: TxtBold,{font},{px},&H00FFFFFF,&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,"
              f"{max(3, px // 9)},2,5,{margin},{margin},0,1\n"
              f"Style: TxtBox,{font},{px},&H00FFFFFF,&H000000FF,&H00141414,&H00141414,-1,0,0,0,100,100,0,0,3,"
              f"{max(6, px // 4)},0,5,{margin},{margin},0,1\n")
    s = s.replace("\n\n[Events]", "\n" + styles + "\n[Events]", 1)
    for t in texts:
        st = "TxtBox" if t["style"] == "box" else "TxtBold"
        y = int(TEXT_POS[t["pos"]] * H)
        s += f"Dialogue: 5,{_ts(t['start'])},{_ts(t['end'])},{st},,0,0,0,,{{\\an5\\pos({W // 2},{y})\\fad(150,150)}}{t['text']}\n"
    ass_path.write_text(s, encoding="utf-8")


# Reaction stamps tapped while recording a reaction: big word stamps that pop in.
# (libass can't draw colour emoji, so the emoji live on the app's buttons.)
STAMPS = {  # kind: (label, box colour &HBBGGRR, text colour, sound)
    "lol": ("LOL", "&H0000D7FF", "&H00141414", "pop"),
    "fire": ("FIRE", "&H00004FFF", "&H00FFFFFF", "boom"),
    "wow": ("WOW", "&H00FF8A3D", "&H00FFFFFF", "ding"),
    "dead": ("DEAD", "&H00E0447A", "&H00FFFFFF", "bass"),
    "facts": ("FACTS", "&H0057B83A", "&H00FFFFFF", "impact"),
    "cap": ("CAP", "&H004040E8", "&H00FFFFFF", "swoosh"),
    "love": ("LOVE", "&H00A040FF", "&H00FFFFFF", "pop"),
}
STAMP_S = 1.4


def clip_stamps(raw, duration: float) -> list[tuple[float, str]]:
    out = []
    for it in (raw or [])[:60]:
        try:
            t, kind = float(it.get("t")), str(it.get("kind"))
        except (AttributeError, TypeError, ValueError):
            continue
        if kind in STAMPS and 0 <= t < duration:
            out.append((round(t, 3), kind))
    return sorted(out)


def append_stamps(ass_path: Path, stamps: list[tuple[float, str]], W: int, H: int, font: str = "Arial") -> None:
    """Pop-in word stamps at the tapped moments, alternating positions and tilts."""
    s = ass_path.read_text(encoding="utf-8")
    px = int(0.075 * H if H >= W else 0.11 * H)
    styles = "".join(
        f"Style: Stamp_{k},{font},{px},{fg},&H000000FF,{bg},{bg},-1,0,0,0,100,100,2,0,3,{max(8, px // 4)},0,5,0,0,0,1\n"
        for k, (_, bg, fg, _) in STAMPS.items())
    s = s.replace("\n\n[Events]", "\n" + styles + "\n[Events]", 1)
    spots = [(0.30, 0.22, -7), (0.70, 0.26, 6), (0.50, 0.18, -4), (0.32, 0.34, 5), (0.68, 0.16, -6)]
    for i, (t, kind) in enumerate(stamps):
        x, y, rot = spots[i % len(spots)]
        anim = (f"\\an5\\pos({int(x * W)},{int(y * H)})\\frz{rot}\\fscx40\\fscy40"
                f"\\t(0,140,\\fscx118\\fscy118)\\t(140,260,\\fscx100\\fscy100)\\fad(60,220)")
        s += f"Dialogue: 6,{_ts(t)},{_ts(t + STAMP_S)},Stamp_{kind},,0,0,0,,{{{anim}}}{STAMPS[kind][0]}\n"
    ass_path.write_text(s, encoding="utf-8")
