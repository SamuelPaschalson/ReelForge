"""Story videos: a topic (or your own script) becomes a narrated video with no source video.

    script   the connected AI writes scenes (narration, what to show, a short heading),
             or your own script is split into scenes (no AI needed for that);
    voice    the free local narrator (or an ElevenLabs voice) reads each scene;
    footage  your own images and clips where you gave them (images zoom and pan slowly),
             stock video from Pexels / Pixabay for the rest (stages/broll.py), a new
             shot about every 3 seconds; a plain card when nothing is found;
    render   story/story.mp4 is then treated like any source video, so the normal clip
             renderer adds word-by-word captions, the format, watermark, title card and
             progress bar, and Restyle works on it.

Files in <project>/story/: request.json, script.json, narration.wav, lines.json, cuts.json,
texts.json (scene headings), story.mp4, analysis.json, candidate.json.
"""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path

from .config import Config
from .media import ffmpeg_bin

STYLES = {
    "explainer": "Clear and friendly: explain the topic step by step with concrete examples.",
    "story": "Narrative: tell it as a story with a hook, rising tension and a satisfying ending.",
    "facts": "Fast facts: surprising, specific facts one after another, each one a mini reveal.",
    "motivation": "Motivational: direct, punchy lines that speak to the viewer, building to a strong close.",
}
WORDS_PER_MIN = 150
MAX_SCENES = 60
SHOT_S = 3.0          # a new shot about this often
SHOT_MAX_S = 3.4      # stock pieces are 3.5 s long (broll.fetch)
HEADING_S = 2.4

SYSTEM = (
    "You write scripts for short faceless videos made from stock footage and a voiceover. "
    "Write for the ear: short sentences, no stage directions, no emojis, no hashtags. "
    "Open with a hook in the first line. Never invent quotes from real people or claim facts you aren't sure of."
)
SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "scenes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"text": {"type": "string"}, "visual": {"type": "string"}, "heading": {"type": "string"}},
                "required": ["text", "visual", "heading"],
            },
        },
    },
    "required": ["title", "scenes"],
}


def _request_key(topic: str, script_text: str, minutes: float, style: str, language: str) -> str:
    return hashlib.sha1(json.dumps([topic, script_text, round(minutes, 2), style, language]).encode()).hexdigest()[:16]


def split_script(text: str, per_scene: int = 2) -> list[dict]:
    """Your own script without AI: sentences, two per scene, footage from their concrete words."""
    from .stages.broll import heuristic_query
    sents = [s.strip() for s in re.split(r"(?<=[.!?\u3002\uff01\uff1f])\s+|\n+", text or "") if s.strip()]
    scenes = []
    for i in range(0, len(sents), per_scene):
        chunk = " ".join(sents[i:i + per_scene])
        scenes.append({"text": chunk, "visual": heuristic_query(chunk) or "abstract background", "heading": ""})
    return scenes[:MAX_SCENES]


def clean_scenes(raw) -> list[dict]:
    out = []
    for sc in raw or []:
        if not isinstance(sc, dict):
            continue
        text = " ".join(str(sc.get("text") or "").split())[:500]
        if not text:
            continue
        visual = re.sub(r"[^\w\s'-]", " ", str(sc.get("visual") or "")).strip().lower()
        heading = " ".join(str(sc.get("heading") or "").split())[:50]
        out.append({"text": text, "visual": " ".join(visual.split()[:4]) or "abstract background", "heading": heading})
    return out[:MAX_SCENES]


def write_script(project_dir: Path, cfg: Config, topic: str = "", script_text: str = "", minutes: float = 1.0,
                 style: str = "explainer", language: str = "English", log=print) -> dict:
    out = Path(project_dir) / "story"
    out.mkdir(parents=True, exist_ok=True)
    key = _request_key(topic, script_text, minutes, style, language)
    path = out / "script.json"
    if path.exists():
        try:
            old = json.loads(path.read_text(encoding="utf-8"))
            if old.get("key") == key and old.get("scenes"):
                log("[select] script already written, reusing it")
                return old
        except ValueError:
            pass
    style = style if style in STYLES else "explainer"
    words = int(max(0.25, min(10.0, minutes)) * WORDS_PER_MIN)
    title = topic.strip()[:90]
    if script_text.strip():
        if cfg.llm_enabled:
            from .llm import generate_json
            log("[select] splitting your script into scenes")
            prompt = (f"Split this script into scenes of 1 to 3 sentences. Keep the words as written (fix only obvious typos). "
                      f"For each scene: text, visual (a 1-3 word stock footage search that shows it), heading (2-5 words for "
                      f"on-screen text, or \"\" for most scenes; use it for key points). Also give a short title. Language: {language}.\n"
                      f"<script>\n{script_text[:20000]}\n</script>")
            data = generate_json(prompt, cfg, SYSTEM, SCHEMA, max_tokens=8000)
            scenes, title = clean_scenes(data.get("scenes")), str(data.get("title") or title)[:90]
        else:
            log("[select] splitting your script into scenes (no AI: footage from the words in each line)")
            scenes = split_script(script_text)
    else:
        if not cfg.llm_enabled:
            raise RuntimeError("Writing a script needs an AI key. Connect one in Account settings, or paste your own script.")
        from .llm import generate_json
        log(f"[select] writing a {style} script about {topic[:60]!r}")
        prompt = (f"Topic: {topic[:500]}\nStyle: {STYLES[style]}\nLanguage: {language}\n"
                  f"Length: about {words} words of narration in total, in scenes of 1 to 3 sentences.\n"
                  f"For each scene: text (the narration), visual (a 1-3 word stock footage search that shows it, concrete: "
                  f"'city traffic night', 'hands typing laptop'; never people's names or brands), heading (2-5 words of "
                  f"on-screen text for key points, \"\" for most scenes). Also a short, curiosity-driven title.")
        data = generate_json(prompt, cfg, SYSTEM, SCHEMA, max_tokens=8000)
        scenes, title = clean_scenes(data.get("scenes")), str(data.get("title") or title)[:90]
    if not scenes:
        raise RuntimeError("The AI didn't write any scenes. Try again, or paste your own script.")
    script = {"key": key, "title": title or "Story", "language": language, "style": style, "scenes": scenes}
    path.write_text(json.dumps(script, ensure_ascii=False), encoding="utf-8")
    return script


def shot_lengths(length: float) -> list[float]:
    """A scene's footage as shots of about SHOT_S, none longer than SHOT_MAX_S."""
    k = max(1, round(length / SHOT_S))
    while length / k > SHOT_MAX_S:
        k += 1
    base = round(length / k, 3)
    return [base] * (k - 1) + [round(length - base * (k - 1), 3)]


CARD_COLOURS = [("0x2a1f5c", "0x0f0b1e"), ("0x113a4a", "0x0b1220"), ("0x4a1d3a", "0x140b18"), ("0x1f3d2b", "0x0b140f")]


def _card(out: Path, w: int, h: int, dur: float, k: int = 0) -> None:
    """A plain scene (no stock footage): a slowly moving dark gradient behind the captions."""
    c0, c1 = CARD_COLOURS[k % len(CARD_COLOURS)]
    src = f"gradients=s={w}x{h}:c0={c0}:c1={c1}:x0=0:y0=0:x1={w}:y1={h}:speed=0.01:r=30:d={dur:.3f}"
    for lavfi in (src, f"color=c={c1}:s={w}x{h}:r=30:d={dur:.3f}"):  # older FFmpeg has no gradients
        r = subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "lavfi", "-i", lavfi, "-t", f"{dur:.3f}",
                            "-vf", "format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", str(out)],
                           capture_output=True)
        if r.returncode == 0:
            return
    raise RuntimeError("Couldn't draw a plain scene.")


IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".m4v"}


def _norm(t: str) -> str:
    return " ".join(re.sub(r"[^\w\s]", " ", str(t or "").lower()).split())


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?\u3002\uff01\uff1f])\s+|\n+", text or "") if s.strip()]


def place_media(scenes: list[dict], media: list[dict], script_text: str = "") -> list[list[dict]]:
    """Your own images and clips, per scene. A media item pinned to a line of your script
    ("line": sentence number from 0) goes on the scene that reads that sentence; the rest
    are spread over the free scenes in the order you added them. When there is enough of
    your media (one item for every 3 scenes or better), scenes left over show the nearest
    item of yours instead of stock footage."""
    n = len(scenes)
    out: list[list[dict]] = [[] for _ in range(n)]
    items = [m for m in media or [] if isinstance(m, dict) and m.get("path") and Path(m["path"]).exists()]
    if not n or not items:
        return out
    sents = _sentences(script_text)
    texts = [_norm(sc.get("text")) for sc in scenes]
    auto = []
    for m in items:
        line = m.get("line")
        if isinstance(line, int) and 0 <= line < max(1, len(sents)) and sents:
            target = _norm(sents[line])[:60]
            at = next((i for i, t in enumerate(texts) if target and target in t), None)
            if at is None:
                at = min(n - 1, round(line / max(1, len(sents) - 1) * (n - 1)))
            out[at].append(m)
        else:
            auto.append(m)
    free = [i for i in range(n) if not out[i]] or list(range(n))
    for k, m in enumerate(auto):
        out[free[min(len(free) - 1, k * len(free) // len(auto))]].append(m)
    if len(items) * 3 >= n:   # enough of yours: fill the gaps from the nearest scene that has some
        have = [i for i in range(n) if out[i]]
        for i in range(n):
            if not out[i]:
                j = min(have, key=lambda x: (abs(x - i), -x))   # ties go to the earlier scene
                out[i] = [out[j][-1] if j < i else out[j][0]]
    return out


def strip_metadata(src: Path, out: Path) -> None:
    """A copy of an image or clip with no metadata: EXIF/XMP/text chunks, GPS, camera and
    device, software tags and embedded notes are all dropped. Images are re-encoded at high
    quality in the same format; clips are remuxed without re-encoding."""
    src, out = Path(src), Path(out)
    ext = src.suffix.lower()
    base = [ffmpeg_bin(), "-y", "-v", "error", "-i", str(src), "-map_metadata", "-1", "-map_chapters", "-1",
            "-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact"]
    if ext in VIDEO_EXT:
        cmd = base + ["-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "-dn", "-sn"]
        if ext in (".mp4", ".mov", ".m4v"):
            cmd += ["-movflags", "+faststart"]
    elif ext in (".jpg", ".jpeg"):
        cmd = base + ["-frames:v", "1", "-q:v", "1"]
    elif ext == ".webp":
        cmd = base + ["-frames:v", "1", "-c:v", "libwebp", "-lossless", "0", "-quality", "95"]
    elif ext == ".png":
        cmd = base + ["-frames:v", "1"]
    else:
        raise RuntimeError("Use a PNG, JPG or WebP image, or an MP4, MOV or WebM clip.")
    r = subprocess.run(cmd + [str(out)], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0 or not out.exists() or out.stat().st_size == 0:
        raise RuntimeError(f"Couldn't read {src.name}. Try saving it again as PNG, JPG or MP4.")


def _image_size(src: Path) -> tuple[int, int]:
    from .media import ffprobe_bin
    r = subprocess.run([ffprobe_bin(), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                        "-of", "csv=p=0:s=x", str(src)], capture_output=True, text=True)
    try:
        a, b = r.stdout.strip().split("x")[:2]
        return int(a), int(b)
    except ValueError:
        raise RuntimeError(f"Couldn't read {src.name} as an image.") from None


def _motion(src: Path, out: Path, w: int, h: int, dur: float, k: int, start: float = 0.0) -> None:
    """One of your images or clips as a shot of dur seconds. Images move slowly (zoom in,
    zoom out, drift); a picture much wider than the frame pans across it instead of losing
    its sides. Clips play muted from start, looping if they are shorter than the shot."""
    ext = src.suffix.lower()
    enc = ["-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", str(out)]
    if ext in VIDEO_EXT:
        vf = f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,fps=30"
        cmd = [ffmpeg_bin(), "-y", "-v", "error", "-stream_loop", "-1", "-ss", f"{start:.3f}", "-i", str(src),
               "-t", f"{dur:.3f}", "-vf", vf] + enc
    else:
        frames = max(2, round(dur * 30))
        iw, ih = _image_size(src)
        wide = iw / max(1, ih) > (w / h) * 1.3
        if wide:   # pan across the middle of a wide picture
            a, b = (0.2, 0.8) if k % 2 == 0 else (0.8, 0.2)
            vf = (f"scale=-2:{round(h * 1.06)},crop={w}:{h}:x='(iw-ow)*({a}+({b}-{a})*min(t/{dur:.3f}\\,1))':y='(ih-oh)/2',"
                  f"setsar=1,fps=30")
        else:
            F = frames - 1
            z = ["1+0.12*on/{F}", "1.12-0.12*on/{F}", "1.1", "1.1"][k % 4].format(F=F)
            x = ["iw/2-(iw/zoom/2)", "iw/2-(iw/zoom/2)", "(iw-iw/zoom)*on/{F}", "iw/2-(iw/zoom/2)"][k % 4].format(F=F)
            y = ["ih/2-(ih/zoom/2)", "ih/2-(ih/zoom/2)", "ih/2-(ih/zoom/2)", "(ih-ih/zoom)*(1-on/{F})"][k % 4].format(F=F)
            vf = (f"scale={w * 2}:{h * 2}:force_original_aspect_ratio=increase,crop={w * 2}:{h * 2},"
                  f"zoompan=z='{z}':x='{x}':y='{y}':d={frames}:s={w}x{h}:fps=30,setsar=1")
        cmd = [ffmpeg_bin(), "-y", "-v", "error", "-loop", "1", "-framerate", "30", "-i", str(src),
               "-t", f"{dur:.3f}", "-vf", vf, "-frames:v", str(frames)] + enc
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0 or not out.exists():
        raise RuntimeError(f"Couldn't use {src.name}: {(r.stderr or '').strip()[-200:]}")


def assemble(project_dir: Path, cfg: Config, voice: str, w: int, h: int, log=print,
             media: list | None = None, script_text: str = "") -> Path:
    from . import voiceover as vo
    from .recap import line_pauses
    from .stages import broll

    out = Path(project_dir) / "story"
    script = json.loads((out / "script.json").read_text(encoding="utf-8"))
    scenes = script["scenes"]
    texts = [s["text"] for s in scenes]
    log(f"[render] voicing {len(texts)} scenes")
    voice_wav = out / "narration.wav"
    try:
        spans = vo.synthesize_lines(texts, voice_wav, voice=voice, log=log, pauses=line_pauses(texts))
    except RuntimeError as exc:
        if not vo.is_elevenlabs(voice):
            raise
        log(f"[render] {exc} Using the free RinDrow narrator instead.")
        spans = vo.synthesize_lines(texts, voice_wav, voice=vo.DEFAULT_VOICE, log=log, pauses=line_pauses(texts))
    total = spans[-1][1] + 0.4

    parts = out / "parts"
    parts.mkdir(exist_ok=True)
    for f in parts.glob("*.mp4"):
        f.unlink()
    cache = Path(cfg.work_dir) / "_broll"
    have_stock = broll.available()
    if not have_stock:
        log("[render] no stock footage key set up (Admin > B-roll stock footage): plain cards instead")
    placed = place_media(scenes, media or [], script_text)
    mine = sum(1 for p in placed if p)
    if mine:
        log(f"[render] your images and clips on {mine} of {len(scenes)} scenes")
    cuts, n, found = [], 0, 0
    offsets: dict[str, float] = {}
    for i, (sc, (a, b)) in enumerate(zip(scenes, spans)):
        length = (b - a) + (0.4 if i == len(scenes) - 1 else 0.0)
        if placed[i]:
            d = round(length / len(placed[i]), 3)
            for j, m in enumerate(placed[i]):
                dj = d if j < len(placed[i]) - 1 else round(length - d * j, 3)
                p = parts / f"{n:04d}.mp4"
                start = offsets.get(m["path"], 0.0)
                _motion(Path(m["path"]), p, w, h, dj, n, start)
                offsets[m["path"]] = start + dj
                cuts.append({"dur": dj, "scene": i})
                n += 1
            continue
        used: set[str] = set()
        last = None
        for d in shot_lengths(length):
            got = broll.fetch(sc["visual"], w, h, cache, avoid=used, log=lambda m: log(f"[render] {m}")) if have_stock else None
            if got:
                used.add(f"{got['source']}_{got['id']}")
                last, found = got["path"], found + 1
            p = parts / f"{n:04d}.mp4"
            if got or last:
                subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-i", got["path"] if got else last, "-t", f"{d:.3f}",
                                "-vf", f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,fps=30,"
                                       f"tpad=stop_mode=clone:stop_duration=1,trim=duration={d:.3f},format=yuv420p",
                                "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", str(p)], check=True, capture_output=True)
            else:
                _card(p, w, h, d, i)
            cuts.append({"dur": d, "scene": i})
            n += 1
        if (i + 1) % 5 == 0:
            log(f"[render] footage for {i + 1}/{len(scenes)} scenes")
    log(f"[render] {found} stock shots across {len(scenes)} scenes")
    (parts / "list.txt").write_text("\n".join(f"file '{k:04d}.mp4'" for k in range(n)), encoding="utf-8")
    footage = out / "footage.mp4"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(parts / "list.txt"),
                    "-c", "copy", str(footage)], check=True, capture_output=True)
    final = out / "story.mp4"
    subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-i", str(footage), "-i", str(voice_wav),
                    "-filter_complex", f"[1:a]aresample=48000,apad=whole_dur={total:.3f}[a]",
                    "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-t", f"{total:.3f}",
                    "-movflags", "+faststart", str(final)], check=True, capture_output=True)
    for f in parts.glob("*"):
        f.unlink()
    footage.unlink(missing_ok=True)

    lines = [{"text": sc["text"], "start": round(a, 3), "end": round(b, 3)} for sc, (a, b) in zip(scenes, spans)]
    (out / "lines.json").write_text(json.dumps(lines, ensure_ascii=False), encoding="utf-8")
    (out / "cuts.json").write_text(json.dumps(cuts), encoding="utf-8")
    heads = [{"text": sc["heading"], "start": round(a, 3), "end": round(min(b, a + HEADING_S), 3), "pos": "top", "style": "box"}
             for sc, (a, b) in zip(scenes, spans) if sc.get("heading")]
    (out / "texts.json").write_text(json.dumps(heads, ensure_ascii=False), encoding="utf-8")
    return final


def build_analysis(project_dir: Path, cfg: Config, log=print) -> None:
    """story/analysis.json + story/candidate.json, and the project's analysis.json: the
    finished story described like any source video, so the normal renderer handles it."""
    from .media import probe
    from .recap import narration_words
    from .schemas import Analysis, ClipCandidate, ClipScores, Sentence, SpeechSegment

    project_dir = Path(project_dir)
    out = project_dir / "story"
    lines = json.loads((out / "lines.json").read_text(encoding="utf-8"))
    cuts = json.loads((out / "cuts.json").read_text(encoding="utf-8"))
    script = json.loads((out / "script.json").read_text(encoding="utf-8"))
    src = probe(out / "story.mp4")
    src.title = script.get("title") or None
    log("[render] timing every word for the captions")
    words = narration_words(out / "narration.wav", lines, cfg, lambda m: log(m.replace("[recap]", "[render]")))
    t, bounds = 0.0, []
    for c in cuts:
        t += c["dur"]
        bounds.append(round(t, 3))
    ana = Analysis(
        source=src, language=cfg.language or "en", words=words, model="story",
        sentences=[Sentence(start=x["start"], end=x["end"], text=x["text"]) for x in lines],
        speech_segments=[SpeechSegment(start=x["start"], end=x["end"]) for x in lines],
        scene_cuts=bounds[:-1], analyzed=True,
    )
    (out / "analysis.json").write_text(ana.model_dump_json(), encoding="utf-8")
    (project_dir / "analysis.json").write_text(ana.model_dump_json(), encoding="utf-8")
    dur = round(src.duration, 3)
    cand = ClipCandidate(id="clip_01", start=0.0, end=dur, duration=dur, selected=True,
                         transcript=" ".join(x["text"] for x in lines)[:1200],
                         suggested_title=script.get("title") or None, scores=ClipScores(final=1.0))
    (out / "candidate.json").write_text(cand.model_dump_json(), encoding="utf-8")
    (out / "meta.json").write_text(json.dumps({
        "title": script.get("title") or None,
        "description": (lines[0]["text"] if lines else "")[:300],
        "transcript": " ".join(x["text"] for x in lines)[:1200],
        "summary": lines[0]["text"] if lines else None,
        "reason": f"Story video: {script.get('style', 'explainer')}, {len(lines)} scenes.",
    }, ensure_ascii=False), encoding="utf-8")
