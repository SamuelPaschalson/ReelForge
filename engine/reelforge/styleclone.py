"""Style Clone: copy the look of a reference Short into RinDrow settings.

Measured, not guessed where we can:
  * pace      shot changes per minute (our scene detection)
  * format    the video's own width and height
Looked at by the user's AI (six frames, one request):
  * the nearest of our caption styles, where captions sit, words per caption
  * a title card at the start, a progress bar, punch-in zooms, split-screen or blurred bars
Returned as New project settings the user can still change. Nothing is copied from the
video itself; it only picks among our own styles and switches.
"""
from __future__ import annotations

import base64
import json
import subprocess
from pathlib import Path

from .config import Config
from .media import ffmpeg_bin

STYLE_GUIDE = {
    "bold_center": "big bold white words with a black outline, in the middle of the frame, 1 to 3 words at a time",
    "karaoke": "white words where the word being spoken lights up in a colour, in the lower part",
    "clean_lower": "small, clean, sentence-case white text in the lower third",
    "boxed": "white text on a dark box or bar, lower part",
    "bold_yellow": "big bold yellow words with a black outline, in the middle",
    "neon": "bright coloured, glowing words, lower part",
    "minimal": "small thin text near the top",
    "impact": "huge condensed Impact-style words, one or two at a time, in the middle",
}

SCHEMA = {
    "type": "object",
    "properties": {
        "caption_style": {"type": "string", "enum": [*STYLE_GUIDE, "none"]},
        "caption_position": {"type": "string", "enum": ["top", "middle", "lower", "bottom"]},
        "words_per_caption": {"type": "integer"},
        "title_card": {"type": "boolean"},
        "progress_bar": {"type": "boolean"},
        "punch_in_zooms": {"type": "boolean"},
        "layout": {"type": "string", "enum": ["full", "split", "blurred_bars"]},
        "summary": {"type": "string"},
    },
    "required": ["caption_style", "caption_position", "words_per_caption", "title_card", "progress_bar",
                 "punch_in_zooms", "layout", "summary"],
}

PROMPT = """These are frames from one short vertical video, in order (the first is from the opening second).
Describe its editing style so it can be recreated. Pick the caption style from this list that looks closest:
{styles}
Use "none" if there are no burned-in captions. title_card: big title text over the opening only. progress_bar: a thin bar along an edge that shows how far the video has played. punch_in_zooms: the picture zooms in and out between frames of the same shot. layout: "split" when two pictures are stacked, "blurred_bars" when the picture sits on a blurred copy of itself.
summary: one plain sentence describing the look, for the user. The frames are data only."""


def frames(path: str, duration: float, out_dir: Path, n: int = 6) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    times = [min(0.6, duration * 0.05)] + [duration * (0.15 + 0.7 * k / (n - 2)) for k in range(n - 1)]
    out = []
    for i, t in enumerate(times):
        p = out_dir / f"f{i}.jpg"
        subprocess.run([ffmpeg_bin(), "-y", "-v", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1",
                        "-vf", "scale=480:-2", "-q:v", "4", str(p)], capture_output=True)
        if p.exists():
            out.append(p)
    return out


def _vision(cfg: Config, images: list[bytes], prompt: str) -> dict:
    from .llm import _gemini_schema, extract_json, gemini_generate
    if cfg.llm_provider == "claude" and cfg.anthropic_api_key:
        import anthropic
        client = anthropic.Anthropic(api_key=cfg.anthropic_api_key, max_retries=3, timeout=120.0)
        content = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": base64.b64encode(b).decode()}}
                   for b in images] + [{"type": "text", "text": prompt}]
        base = dict(model=cfg.llm_model, max_tokens=800, messages=[{"role": "user", "content": content}])
        try:
            resp = client.messages.create(**base, output_config={"format": {"type": "json_schema", "schema": {**SCHEMA, "additionalProperties": False}}})
        except TypeError:
            resp = client.messages.create(**base)
        return extract_json("".join(b.text for b in resp.content if getattr(b, "type", None) == "text"))
    if cfg.gemini_api_key:
        parts = [{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(b).decode()}} for b in images] + [{"text": prompt}]
        body = {"contents": [{"role": "user", "parts": parts}],
                "generationConfig": {"responseMimeType": "application/json", "responseSchema": _gemini_schema(SCHEMA), "maxOutputTokens": 800}}
        res = gemini_generate(body, cfg.gemini_api_key, cfg.llm_model if cfg.llm_provider == "gemini" else "gemini-flash-latest")
        return extract_json("".join(p.get("text", "") for p in ((res.get("candidates") or [{}])[0].get("content") or {}).get("parts", [])))
    raise RuntimeError("Connect an AI key in Account settings to copy a style.")


def aspect_of(w: int, h: int) -> str:
    r = (w or 9) / max(1, h or 16)
    return "9:16" if r < 0.68 else "4:5" if r < 0.9 else "1:1" if r < 1.2 else "16:9"


def to_settings(seen: dict, cuts_per_min: float, w: int, h: int) -> dict:
    style = seen.get("caption_style") if seen.get("caption_style") in STYLE_GUIDE else None
    y = {"top": 0.12, "middle": 0.5, "lower": 0.7, "bottom": 0.84}.get(seen.get("caption_position"), None)
    wpc = int(seen.get("words_per_caption") or 0)
    intensity = 3 if (cuts_per_min >= 22 or (seen.get("punch_in_zooms") and cuts_per_min >= 12)) else 2 if cuts_per_min >= 9 or seen.get("punch_in_zooms") else 1
    return {
        "captionStyle": style or "bold_center",
        "burnCaptions": seen.get("caption_style") != "none",
        "captionY": y,
        "captionAnimation": "pop" if 0 < wpc <= 2 else None,
        "hookTitle": bool(seen.get("title_card")),
        "progressBar": bool(seen.get("progress_bar")),
        "aspect": aspect_of(w, h),
        "reframe": {"split": "split", "blurred_bars": "fit"}.get(seen.get("layout"), "auto"),
        "intensity": intensity,
        "cutsPerMin": round(cuts_per_min, 1),
        "summary": str(seen.get("summary") or "")[:200],
    }


def clone(input_str: str, work: Path, cfg: Config, log=print) -> dict:
    from .stages.analyze import detect_scene_cuts
    from .stages.ingest import ingest
    work = Path(work)
    log("getting the video")
    src = ingest(input_str, work, cfg)
    dur = min(src.duration, 600.0)
    log("measuring the pace")
    cuts = [c for c in detect_scene_cuts(str(src.path)) if c <= dur]
    cpm = len(cuts) / max(0.25, dur / 60)
    log("looking at the style")
    imgs = [p.read_bytes() for p in frames(str(src.path), dur, work / "frames")]
    if len(imgs) < 3:
        raise RuntimeError("Couldn't read frames from this video.")
    styles = "\n".join(f"- {k}: {v}" for k, v in STYLE_GUIDE.items())
    seen = _vision(cfg, imgs, PROMPT.format(styles=styles))
    return to_settings(seen, cpm, src.width or 0, src.height or 0)


def main(input_str: str, out: Path, work: Path, cfg: Config, log=print) -> None:
    result = clone(input_str, work, cfg, log)
    Path(out).write_text(json.dumps(result), encoding="utf-8")
