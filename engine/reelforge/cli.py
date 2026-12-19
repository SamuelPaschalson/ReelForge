"""Command-line interface.

    reelforge run <input> [--model small] [--aspect 9:16] [--n 8] ...
    reelforge rerender <project_dir> [--aspect 1:1] [--caption-style karaoke]
    reelforge translate <project_dir> --lang fr [--clip clip_01]
    reelforge probe <input>
    reelforge doctor

<input> is a local media file or a video URL.

Errors are printed as a single "ERROR: <message>" line on stderr with exit code
2, so callers (the API) can show a clean message instead of a traceback.
"""

from __future__ import annotations

import sys
import traceback
from pathlib import Path

import re
import typer

from . import __version__
from .config import Config
from .stages.maxedit import GRADES

app = typer.Typer(add_completion=False, help="RinDrow Core Clip Engine")


def _echo(msg: str) -> None:
    typer.echo(msg)


def _fail(exc: BaseException) -> None:
    if "--debug" in sys.argv or __import__("os").environ.get("REELFORGE_DEBUG"):
        traceback.print_exc()
    typer.echo(f"ERROR: {exc}", err=True)
    raise typer.Exit(code=2)


def _apply_brand(cfg: Config, brand_kit: str | None) -> None:
    if not brand_kit:
        return
    import json
    try:
        data = json.loads(brand_kit)
    except json.JSONDecodeError as exc:
        raise typer.BadParameter(f"--brand-kit is not valid JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise typer.BadParameter("--brand-kit must be a JSON object")
    cfg.brand_kit = data


def _apply_overlays(cfg: Config, overlays: str | None) -> None:
    """--overlays JSON (asset paths already resolved by the API)."""
    if not overlays:
        return
    import json
    try:
        data = json.loads(overlays)
    except json.JSONDecodeError as exc:
        raise typer.BadParameter(f"--overlays is not valid JSON: {exc}") from exc
    cfg.overlays = data if isinstance(data, dict) else None


def _apply_render_opts(cfg: Config, aspect, caption_style, reframe_mode, hook_title,
                       progress_bar, watermark, fade=None, denoise=None, trim=None,
                       caption_lang=None, part_label=None, clean_meta=None, wm=None, loop=None) -> None:
    for key, value in (wm or {}).items():  # watermark / captions / loudness options
        if value is not None:
            setattr(cfg, key, value)
    if part_label is not None:
        cfg.part_label = part_label
    if clean_meta is not None:
        cfg.clean_metadata = clean_meta
    if fade is not None:
        cfg.fade_out = fade
    if loop is not None:
        cfg.loop_end = loop
    if denoise is not None:
        cfg.denoise = denoise
    if trim is not None:
        cfg.trim_silence = trim
    if caption_lang is not None:
        cfg.caption_lang = None if caption_lang in ("", "original") else caption_lang
    if aspect:
        cfg.aspect = aspect
    if caption_style:
        cfg.caption_style_id = caption_style
    if reframe_mode:
        cfg.reframe_mode = reframe_mode
    if hook_title is not None:
        cfg.hook_title = hook_title
    if progress_bar is not None:
        cfg.progress_bar = progress_bar
    if watermark is not None:
        cfg.watermark = watermark or None


def _caption_place(cfg: Config, y, anim, size=None) -> None:
    """--caption-y -1 / --caption-anim style / --caption-size m restore the style's own choice."""
    from .styles import ANIMATIONS, CAPTION_SIZES

    if size is not None:
        if size not in CAPTION_SIZES:
            raise typer.BadParameter("--caption-size must be " + "|".join(CAPTION_SIZES))
        cfg.caption_scale = None if size == "m" else CAPTION_SIZES[size]

    if y is not None:
        cfg.caption_y = None if y < 0 else max(0.04, min(0.96, y))
    if anim is not None:
        if anim != "style" and anim not in ANIMATIONS:
            raise typer.BadParameter("--caption-anim must be " + "|".join(ANIMATIONS) + "|style")
        cfg.caption_animation = None if anim == "style" else anim


def _wm(image, position, motion, every, opacity, captions, normalize, sfx=None) -> dict:
    if sfx is not None and sfx not in {"off", "subtle", "punchy"}:
        raise typer.BadParameter("--sfx must be off|subtle|punchy")
    if position is not None and position not in {"smart", "tl", "tr", "bl", "br"}:
        raise typer.BadParameter("--wm-position must be smart|tl|tr|bl|br")
    if motion is not None and motion not in {"static", "hop", "roam"}:
        raise typer.BadParameter("--wm-motion must be static|hop|roam")
    return {
        # None = not given (keep); "" or "none" = remove the image mark
        "watermark_image": None if image is None else ("" if image in ("", "none") else image),
        "watermark_position": position,
        "watermark_motion": motion,
        "watermark_every": None if every is None else max(2.0, min(60.0, every)),
        "watermark_opacity": None if opacity is None else max(0.1, min(1.0, opacity)),
        "burn_captions": captions,
        "normalize_audio": normalize,
        "sfx": sfx,
    }


@app.command()
def run(
    input: str = typer.Argument(..., help="Local media file or video URL"),
    work_dir: Path = typer.Option(Path("out"), "--work-dir", help="Output root"),
    model: str = typer.Option(None, "--model", help="Whisper model (tiny|base|small|large-v3-turbo|distil-large-v3.5|medium|large-v3)"),
    language: str = typer.Option(None, "--language", help="Force language (else auto-detect)"),
    n: int = typer.Option(None, "--n", help="Target number of clips"),
    min_s: float = typer.Option(None, "--min", help="Min clip length (seconds)"),
    max_s: float = typer.Option(None, "--max", help="Max clip length (seconds)"),
    aspect: str = typer.Option(None, "--aspect", help="Output aspect (9:16|4:5|1:1|16:9)"),
    caption_style: str = typer.Option(None, "--caption-style", help="bold_center|karaoke|clean_lower|boxed"),
    reframe_mode: str = typer.Option(None, "--reframe", help="auto|crop|fit|split"),
    instruction: str = typer.Option(None, "--instruction", help="What the clips should be about (needs LLM key)"),
    hook_title: bool = typer.Option(None, "--hook-title/--no-hook-title", help="Title card over the opening"),
    progress_bar: bool = typer.Option(None, "--progress-bar/--no-progress-bar", help="Retention progress bar"),
    watermark: str = typer.Option(None, "--watermark", help="Small corner text mark (e.g. @handle)"),
    brand_kit: str = typer.Option(None, "--brand-kit", help="Caption designer JSON (font, colours, position, ...)"),
    overlays: str = typer.Option(None, "--overlays", help="Brand overlays JSON (now playing, stickers, outro)"),
    fade: bool = typer.Option(None, "--fade/--no-fade", help="Fade in/out each clip (default on)"),
    loop: bool = typer.Option(None, "--loop/--no-loop", help="Loop Ender: the end blends into the first frame"),
    denoise: bool = typer.Option(None, "--denoise/--no-denoise", help="Reduce background noise"),
    trim: bool = typer.Option(None, "--trim/--no-trim", help="Trim dead air at clip edges (default on)"),
    caption_lang: str = typer.Option(None, "--caption-lang", help="Burn captions translated into this language"),
    fill: bool = typer.Option(False, "--fill", help="Add extra picks if the video can't fill --n"),
    quality: int = typer.Option(None, "--quality", help="Link downloads: max height (1080|720|480)"),
    mode: str = typer.Option("clips", "--mode", help="clips (best moments) | parts (split the whole video) | recap (narrated recap)"),
    recap_style: str = typer.Option(None, "--recap-style", help="Recap: dramatic|funny|explained|fast"),
    recap_minutes: float = typer.Option(None, "--recap-minutes", help="Recap: narration minutes (1-20)"),
    recap_voice: str = typer.Option(None, "--recap-voice", help="Recap: voice id"),
    recap_spoilers: bool = typer.Option(None, "--recap-spoilers/--recap-no-spoilers"),
    recap_strength: str = typer.Option(None, "--recap-strength", help="standard | strong (more commentary) | commentary (analysis first, film under 20%)"),
    recap_language: str = typer.Option(None, "--recap-language", help="Recap narration language (English, Spanish, ...)"),
    recap_dub: bool = typer.Option(False, "--recap-dub", help="Re-voice the copied recap script in --recap-language"),
    recap_notes: str = typer.Option(None, "--recap-notes", help="Recap: style wishes"),
    part_len: float = typer.Option(None, "--part-len", help="Parts mode: target seconds per part"),
    part_max: float = typer.Option(None, "--part-max", help="Parts mode: hard limit per part (platform cap)"),
    part_label: bool = typer.Option(None, "--part-label/--no-part-label", help="'Part 1 of 4' card on each part"),
    clean_meta: bool = typer.Option(None, "--clean-meta/--keep-meta", help="Strip source metadata (default on)"),
    watermark_image: str = typer.Option(None, "--watermark-image", help="'reelforge' or a logo image path"),
    wm_position: str = typer.Option(None, "--wm-position", help="smart|tl|tr|bl|br"),
    wm_motion: str = typer.Option(None, "--wm-motion", help="static|hop"),
    wm_every: float = typer.Option(None, "--wm-every", help="Seconds between hops"),
    wm_opacity: float = typer.Option(None, "--wm-opacity", help="0.1-1.0"),
    captions: bool = typer.Option(None, "--captions/--no-captions", help="Burn captions in (default on)"),
    normalize: bool = typer.Option(None, "--normalize/--no-normalize", help="Loudness normalisation (default on)"),
    sfx: str = typer.Option(None, "--sfx", help="Sound effects: off|subtle|punchy"),
    mirror: bool = typer.Option(None, "--mirror/--no-mirror", help="Flip the picture left-right"),
    ai_captions: bool = typer.Option(None, "--ai-captions/--no-ai-captions", help="AI fixes misheard caption words"),
    max_edit: bool = typer.Option(None, "--max-edit/--no-max-edit", help="Punch-ins on every spoken line"),
    smart_cuts: bool = typer.Option(None, "--smart-cuts/--no-smart-cuts", help="Cut, speed up or keep each pause"),
    cold_open: bool = typer.Option(None, "--cold-open/--no-cold-open", help="Hook Engine: open on the most gripping line"),
    pace: bool = typer.Option(None, "--pace/--no-pace", help="Pace Tightener: cut fillers, stutters and dead air"),
    grade: str = typer.Option(None, "--grade", help="Colour look: none|cinematic|vivid|moody|warm"),
    broll: str = typer.Option(None, "--broll", help="Stock-footage cutaways: off|light|more"),
    music: str = typer.Option(None, "--music", help="Background music: off|auto|calm|upbeat|dramatic|<library id>"),
    story_request: Path = typer.Option(None, "--story-request", help="Story video: JSON {topic|script, minutes, style, voice, language} (input is ignored)"),
    layout: str = typer.Option(None, "--layout", help="Smart framing: auto|solo|duo|reaction|context|trio"),
    stay: bool = typer.Option(None, "--layout-stay/--layout-mix", help="Stay on --layout, or prefer it and still switch"),
    borders: str = typer.Option(None, "--borders", help="Smart framing: none|line|gap"),
    caption_y: float = typer.Option(None, "--caption-y", help="Caption height: 0 top .. 1 bottom (-1 = style default)"),
    vocabulary: str = typer.Option(None, "--vocabulary", help="Names/brands to spell right, comma separated"),
    caption_anim: str = typer.Option(None, "--caption-anim", help="pop|bounce|flip|fade|karaoke|typewriter|none|style"),
    caption_size: str = typer.Option(None, "--caption-size", help="s|m|l|xl: caption size against the style's own"),
    render: bool = typer.Option(True, "--render/--no-render", help="Render clips (reframe+captions+export)"),
    resume: bool = typer.Option(True, "--resume/--no-resume", help="Reuse cached transcript/analysis"),
    project: str = typer.Option(None, "--project", help="Deterministic project id (output dir name)"),
    debug: bool = typer.Option(False, "--debug", help="Print tracebacks on error"),
):
    """Full pipeline: ingest -> transcribe -> analyze -> select -> render clips."""
    cfg = Config.from_env(work_dir=work_dir)
    if model:
        cfg.whisper_model = model
    if language:
        cfg.language = language
    if n:
        cfg.target_clips = n
    if min_s:
        cfg.min_clip_s = min_s
        cfg.length_auto = False
    if max_s:
        cfg.max_clip_s = max_s
        cfg.length_auto = False
    if instruction:
        cfg.instruction = instruction
    cfg.fill = fill
    cfg.mode = mode
    if recap_style:
        cfg.recap_style = recap_style
    if recap_minutes:
        cfg.recap_minutes = min(20.0, max(1.0, recap_minutes))
    if recap_voice:
        cfg.recap_voice = recap_voice
    if recap_spoilers is not None:
        cfg.recap_spoilers = recap_spoilers
    if recap_strength in ("standard", "strong", "commentary"):
        cfg.recap_strength = recap_strength
    if recap_language:
        from .voiceover import LANGUAGES
        if recap_language not in LANGUAGES:
            raise typer.BadParameter(f"--recap-language must be one of {', '.join(LANGUAGES)}")
        cfg.recap_language = recap_language
    cfg.recap_dub = bool(recap_dub)
    if recap_notes:
        cfg.recap_notes = recap_notes.strip()[:500] or None
    if quality:
        cfg.max_download_height = max(240, min(2160, quality))
    if part_len:
        cfg.part_len_s = part_len
    if part_max:
        cfg.part_max_s = part_max
    _apply_render_opts(cfg, aspect, caption_style, reframe_mode, hook_title, progress_bar, watermark, fade,
                       denoise, trim, caption_lang, part_label, clean_meta,
                       _wm(watermark_image, wm_position, wm_motion, wm_every, wm_opacity, captions, normalize, sfx), loop=loop)
    _caption_place(cfg, caption_y, caption_anim, caption_size)
    if vocabulary:
        cfg.vocabulary = vocabulary.strip()[:300] or None
    _apply_brand(cfg, brand_kit)
    _apply_overlays(cfg, overlays)
    if mirror is not None:
        cfg.mirror = mirror
    if ai_captions is not None:
        cfg.ai_captions = ai_captions
    if max_edit is not None:
        cfg.max_edit = max_edit
    if smart_cuts is not None:
        cfg.smart_cuts = smart_cuts
    if cold_open is not None:
        cfg.cold_open = cold_open
    if pace is not None:
        cfg.pace = pace
    if grade is not None:
        cfg.grade = grade if grade in GRADES else None
    if broll is not None:
        cfg.broll = broll if broll in ("light", "more") else "off"
    if music is not None:
        cfg.music = (music or "off")[:64]
    if layout:
        from .stages.smartlayout import LAYOUTS
        if layout not in LAYOUTS:
            raise typer.BadParameter("--layout must be " + "|".join(LAYOUTS))
        cfg.layout_lock = layout
    if stay is not None:
        cfg.layout_strict = stay
    if borders:
        if borders not in ("none", "line", "gap"):
            raise typer.BadParameter("--borders must be none|line|gap")
        cfg.borders = borders

    from .pipeline import run_pipeline, run_story

    try:
        if story_request:
            import json as _json
            req = _json.loads(Path(story_request).read_text(encoding="utf-8"))
            manifest = run_story(cfg.work_dir / (project or "story"), cfg, req, progress=_echo)
        else:
            manifest = run_pipeline(input, cfg, progress=_echo, resume=resume, render=render, project_name=project)
    except typer.Exit:
        raise
    except Exception as exc:  # noqa: BLE001 - top-level error surface
        _fail(exc)
        return

    _summary(manifest, render)


@app.command()
def rerender(
    project_dir: Path = typer.Argument(..., help="An existing project output directory"),
    aspect: str = typer.Option(None, "--aspect"),
    caption_style: str = typer.Option(None, "--caption-style"),
    reframe_mode: str = typer.Option(None, "--reframe"),
    hook_title: bool = typer.Option(None, "--hook-title/--no-hook-title"),
    progress_bar: bool = typer.Option(None, "--progress-bar/--no-progress-bar"),
    watermark: str = typer.Option(None, "--watermark"),
    brand_kit: str = typer.Option(None, "--brand-kit"),
    overlays: str = typer.Option(None, "--overlays"),
    fade: bool = typer.Option(None, "--fade/--no-fade"),
    loop: bool = typer.Option(None, "--loop/--no-loop"),
    denoise: bool = typer.Option(None, "--denoise/--no-denoise"),
    trim: bool = typer.Option(None, "--trim/--no-trim"),
    caption_lang: str = typer.Option(None, "--caption-lang", help="Language code, or 'original'"),
    part_label: bool = typer.Option(None, "--part-label/--no-part-label"),
    clean_meta: bool = typer.Option(None, "--clean-meta/--keep-meta"),
    watermark_image: str = typer.Option(None, "--watermark-image"),
    wm_position: str = typer.Option(None, "--wm-position"),
    wm_motion: str = typer.Option(None, "--wm-motion"),
    wm_every: float = typer.Option(None, "--wm-every"),
    wm_opacity: float = typer.Option(None, "--wm-opacity"),
    captions: bool = typer.Option(None, "--captions/--no-captions"),
    normalize: bool = typer.Option(None, "--normalize/--no-normalize"),
    sfx: str = typer.Option(None, "--sfx"),
    mirror: bool = typer.Option(None, "--mirror/--no-mirror"),
    ai_captions: bool = typer.Option(None, "--ai-captions/--no-ai-captions"),
    max_edit: bool = typer.Option(None, "--max-edit/--no-max-edit"),
    smart_cuts: bool = typer.Option(None, "--smart-cuts/--no-smart-cuts"),
    cold_open: bool = typer.Option(None, "--cold-open/--no-cold-open"),
    pace: bool = typer.Option(None, "--pace/--no-pace"),
    grade: str = typer.Option(None, "--grade"),
    broll: str = typer.Option(None, "--broll"),
    music: str = typer.Option(None, "--music"),
    layout: str = typer.Option(None, "--layout"),
    stay: bool = typer.Option(None, "--layout-stay/--layout-mix"),
    borders: str = typer.Option(None, "--borders"),
    caption_y: float = typer.Option(None, "--caption-y"),
    caption_anim: str = typer.Option(None, "--caption-anim"),
    caption_size: str = typer.Option(None, "--caption-size"),
    clip: list[str] = typer.Option(None, "--clip", help="Only these clip ids (repeatable)"),
    debug: bool = typer.Option(False, "--debug"),
):
    """Re-render selected clips with new options, no re-transcription."""
    cfg = Config.from_env()
    _apply_render_opts(cfg, aspect, caption_style, reframe_mode, hook_title, progress_bar, watermark, fade,
                       denoise, trim, caption_lang, part_label, clean_meta,
                       _wm(watermark_image, wm_position, wm_motion, wm_every, wm_opacity, captions, normalize, sfx), loop=loop)
    _caption_place(cfg, caption_y, caption_anim, caption_size)
    _apply_brand(cfg, brand_kit)
    _apply_overlays(cfg, overlays)
    if mirror is not None:
        cfg.mirror = mirror
    if ai_captions is not None:
        cfg.ai_captions = ai_captions
    if max_edit is not None:
        cfg.max_edit = max_edit
    if smart_cuts is not None:
        cfg.smart_cuts = smart_cuts
    if cold_open is not None:
        cfg.cold_open = cold_open
    if pace is not None:
        cfg.pace = pace
    if grade is not None:
        cfg.grade = grade if grade in GRADES else None
    if broll is not None:
        cfg.broll = broll if broll in ("light", "more") else "off"
    if music is not None:
        cfg.music = (music or "off")[:64]
    if layout:
        from .stages.smartlayout import LAYOUTS
        if layout not in LAYOUTS:
            raise typer.BadParameter("--layout must be " + "|".join(LAYOUTS))
        cfg.layout_lock = layout
    if stay is not None:
        cfg.layout_strict = stay
    if borders:
        if borders not in ("none", "line", "gap"):
            raise typer.BadParameter("--borders must be none|line|gap")
        cfg.borders = borders
    from .pipeline import rerender_project

    try:
        manifest = rerender_project(project_dir, cfg, progress=_echo, clip_ids=clip or None)
    except Exception as exc:  # noqa: BLE001
        _fail(exc)
        return
    _summary(manifest, True)


@app.command("copy")
def copy_cmd(
    project_dir: Path = typer.Argument(..., help="An existing project output directory"),
    clip: str = typer.Option(..., "--clip", help="Clip id"),
    platform: str = typer.Option("youtube", "--platform"),
    out: Path = typer.Option(..., "--out", help="Where to write the JSON result"),
    lane: str = typer.Option("", "--lane", help="The channel's niche, so the copy speaks to that audience"),
):
    """Write post copy (title, caption, hashtags, tags, 3 title options, thumbnail text) for one clip."""
    import json
    try:
        from .copywriter import write_copy
        if platform not in {"youtube", "tiktok", "instagram", "facebook"}:
            raise ValueError("Unknown platform.")
        result = write_copy(project_dir, clip, platform, Config.from_env(), lane=lane)
        out.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    except Exception as exc:  # noqa: BLE001
        _fail(exc)


@app.command()
def translate(
    project_dir: Path = typer.Argument(..., help="An existing project output directory"),
    lang: str = typer.Option(..., "--lang", help="Target language code (fr, es, de, pt, ar, hi, ja, ...)"),
    clip: list[str] = typer.Option(None, "--clip", help="Only these clip ids (repeatable)"),
    debug: bool = typer.Option(False, "--debug"),
):
    """Translate clip subtitles; writes clips/<id>.<lang>.srt (needs the AI key)."""
    cfg = Config.from_env()
    from .translate import translate_project

    try:
        done = translate_project(project_dir, lang, cfg, clip_ids=clip or None, progress=_echo)
    except Exception as exc:  # noqa: BLE001
        _fail(exc)
        return
    _echo(f"[done] translated {len(done)} clip(s) into {lang}")


@app.command("style-clone")
def style_clone(
    input: str = typer.Argument(..., help="A link to, or file of, a Short whose look you like"),
    out: Path = typer.Option(..., "--out", help="Where to write the settings (JSON)"),
    work: Path = typer.Option(..., "--work", help="Scratch folder (download, frames)"),
    full: bool = typer.Option(False, "--breakdown", help="Shot-by-shot breakdown (and a remake plan with --topic)"),
    topic: str = typer.Option("", "--topic", help="Your own video's topic, for the remake plan"),
):
    """Copy a reference video's look into RinDrow settings (needs the AI key)."""
    cfg = Config.from_env()
    from .styleclone import main as clone_main, main_breakdown

    try:
        if full:
            main_breakdown(input, out, work, cfg, topic=topic, log=lambda m: _echo(f"PROGRESS style: {m}"))
        else:
            clone_main(input, out, work, cfg, log=lambda m: _echo(f"PROGRESS style: {m}"))
    except Exception as exc:  # noqa: BLE001
        _fail(exc)
        return
    _echo("DONE style")


@app.command("clean-media")
def clean_media(src: Path = typer.Argument(..., help="An uploaded image or clip"),
                out: Path = typer.Argument(..., help="Where to write the copy without metadata")):
    """Re-save an upload without its metadata (location, camera, device, software and
    embedded notes), so stored files keep none of it. Clips keep their video and sound as is."""
    from .story import strip_metadata

    try:
        strip_metadata(src, out)
    except Exception as exc:  # noqa: BLE001
        _fail(exc)
        return
    _echo("DONE clean-media")


@app.command("cover")
def cover(
    out: Path = typer.Option(..., "--out", help="Where to write the cover (JPG)"),
    video: Path = typer.Option(None, "--video", help="Take a frame from this clip"),
    at: float = typer.Option(0.0, "--at", help="Seconds into the clip"),
    image: Path = typer.Option(None, "--image", help="Or use this picture"),
):
    """Make a post cover: a frame of the clip or the user's picture, as a JPG under 2 MB."""
    from .metadata import make_cover

    try:
        make_cover(out, video=video, at=at, image=image)
    except Exception as exc:  # noqa: BLE001
        _fail(exc)
        return
    _echo("DONE cover")


@app.command()
def thumbs(
    project_dir: Path = typer.Argument(..., help="A finished project folder"),
    clip: str = typer.Option(..., "--clip", help="Clip id, e.g. clip_01"),
    text: list[str] = typer.Option(None, "--text", help="Thumbnail words (repeat for different ones per thumbnail)"),
):
    """Make three thumbnails for a clip: clean frames with big text (no AI). Writes clips/<clip>.thumb1..3.jpg."""
    from .thumbs import make_thumbnails

    if not re.fullmatch(r"clip_\d{1,3}", clip or ""):
        _fail(ValueError("Unknown clip."))
        return
    try:
        made = make_thumbnails(project_dir, clip, list(text or []), log=_echo)
    except Exception as exc:  # noqa: BLE001
        _fail(exc)
        return
    _echo(f"DONE thumbs {len(made)}")


@app.command("fair-use")
def fair_use(project_dir: Path = typer.Argument(..., help="A finished recap's project folder")):
    """Measure a recap's commentary and write recap/fair_use.json (no AI, a few milliseconds)."""
    from .recap import fair_use_report

    try:
        r = fair_use_report(project_dir)
    except Exception as exc:  # noqa: BLE001
        _fail(exc)
        return
    _echo(f"DONE fair-use {r['score']} {r['label']}")


def _summary(manifest, render: bool) -> None:
    _echo("")
    _echo("=" * 64)
    _echo(f"  Project    : {manifest.project}")
    _echo(f"  Output     : {manifest.project_dir}")
    _echo(f"  Language   : {manifest.language}")
    _echo(f"  Words      : {manifest.n_words}   Sentences: {manifest.n_sentences}")
    _echo(f"  Candidates : {manifest.n_candidates}   Selected: {manifest.n_selected}"
          f"   LLM: {'yes' if manifest.llm_used else 'no'}")
    _echo("-" * 64)
    for clip in manifest.clips:
        mark = "OK " if (clip.qa and clip.qa.passed) else ("-- " if not render else "XX ")
        reasons = ""
        if clip.qa and not clip.qa.passed:
            reasons = "  <- " + "; ".join(clip.qa.reasons)
        elif clip.error:
            reasons = f"  <- {clip.error[:80]}"
        _echo(f"  [{mark}] {clip.id}  {clip.status:<9} {clip.layout or '':<5} {clip.title or ''}{reasons}")
    _echo("=" * 64)


@app.command()
def explainer(
    out_dir: Path = typer.Option(..., "--out-dir", help="Folder for the finished explainer.mp4"),
    topic_file: Path = typer.Option(..., "--topic-file", help="UTF-8 text file with the material"),
    cache: Path = typer.Option(..., "--cache", help="JSON file caching per-key setup IDs (no secrets)"),
    aspect: str = typer.Option("9:16", "--aspect"),
    style: str = typer.Option("default", "--style"),
    audience: str = typer.Option("general", "--audience"),
    budget: float = typer.Option(3.0, "--budget", help="Hard spending cap in USD on the user's key"),
    max_minutes: float = typer.Option(40.0, "--max-minutes"),
    provider: str = typer.Option("claude", "--provider", help="claude (Managed Agents) or gemini (our Docker sandbox)"),
):
    """Make an animated explainer: Claude Managed Agents (ANTHROPIC_API_KEY) or
    Gemini in a local Docker sandbox (GEMINI_API_KEY)."""
    import os
    import anthropic
    from . import explainer as ex
    try:
        if style == "objects":
            # Object story: our own fixed pipeline (reelforge/chapters.py), Gemini for script and pictures.
            from . import chapters
            if aspect not in {"9:16", "16:9", "1:1"}:
                raise ValueError("Unsupported explainer option.")
            key = os.environ.pop("GEMINI_API_KEY", "") or ""
            if not key:
                raise RuntimeError("Object stories need a Gemini key for the pictures. Add one in Account settings.")
            topic = topic_file.read_text("utf-8")[:12000]
            if len(topic.strip()) < 3:
                raise ValueError("Tell us what the story should be about.")
            progress = lambda m: _echo(f"PROGRESS explainer: {m}")  # noqa: E731
            chapters.make(out_dir, topic, aspect, key, progress, cancel_file=out_dir / "cancel")
            del key
            _echo("DONE explainer.mp4")
            return
        if provider == "gemini":
            from . import explainer_gemini as gx
            if aspect not in {"9:16", "16:9", "1:1"} or style not in {"default", "paper", "blueprint"} \
                    or audience not in {"general", "eli5", "technical"}:
                raise ValueError("Unsupported explainer option.")
            if not 0.5 <= budget <= 25 or not 5 <= max_minutes <= 90:
                raise ValueError("Budget or time limit out of range.")
            key = os.environ.pop("GEMINI_API_KEY", "") or ""
            if not key:
                raise RuntimeError("Connect your AI account in Account settings to make explainers.")
            if not gx.docker_available():
                raise RuntimeError("The explainer studio for this AI isn't installed on the server yet.")
            topic = topic_file.read_text("utf-8")[:12000]
            if len(topic.strip()) < 3:
                raise ValueError("Tell us what the explainer should be about.")
            progress = lambda m: _echo(f"PROGRESS explainer: {m}")  # noqa: E731
            progress("Preparing the studio")
            # Spending limit as an input-token cap (about $1.25 per million input tokens).
            token_cap = int(budget / 1.25 * 1_000_000)
            raw = gx.run_gemini(key, ex.build_request(topic, aspect, style, audience).replace("/mnt/session/outputs/", "/work/outputs/"),
                                out_dir, progress, max_minutes, token_cap, cancel_file=out_dir / "cancel")
            del key
            progress("Finishing the video")
            ex.sanitize_video(raw, out_dir / "explainer.mp4", aspect)
            _echo("DONE explainer.mp4")
            return

        if aspect not in {"9:16", "16:9", "1:1"} or style not in {"default", "paper", "blueprint"} \
                or audience not in {"general", "eli5", "technical"}:
            raise ValueError("Unsupported explainer option.")
        if not 0.5 <= budget <= 25 or not 5 <= max_minutes <= 90:
            raise ValueError("Budget or time limit out of range.")
        key = os.environ.get("ANTHROPIC_API_KEY") or ""
        if not key:
            raise RuntimeError("Connect your AI account in Account settings to make explainers.")
        topic = topic_file.read_text("utf-8")[:12000]
        if len(topic.strip()) < 3:
            raise ValueError("Tell us what the explainer should be about.")
        # The key lives only in this client; it is never put into the sandbox or logged.
        client = anthropic.Anthropic(api_key=key, max_retries=4, timeout=120)
        os.environ.pop("ANTHROPIC_API_KEY", None)
        progress = lambda m: _echo(f"PROGRESS explainer: {m}")  # noqa: E731
        entry = ex.ensure_setup(client, cache, ex.key_fingerprint(key), progress)
        del key
        progress("Writing the script and building scenes")
        raw = ex.run_session(client, entry, ex.build_request(topic, aspect, style, audience),
                             out_dir, progress, budget, max_minutes,
                             cancel_file=out_dir / "cancel")
        progress("Finishing the video")
        ex.sanitize_video(raw, out_dir / "explainer.mp4", aspect)
        _echo("DONE explainer.mp4")
    except anthropic.AuthenticationError:
        _fail(RuntimeError("Your connected AI key was rejected. Check it in Account settings."))
    except anthropic.PermissionDeniedError:
        _fail(RuntimeError("Your connected AI account doesn't have access to the explainer studio yet (it needs Managed Agents access in the Anthropic Console)."))
    except anthropic.RateLimitError:
        _fail(RuntimeError("Your connected AI account hit a rate limit. Try again in a few minutes."))
    except anthropic.APIStatusError as exc:
        # Never show raw API errors (JSON, request IDs) to users.
        text = str(getattr(exc, "message", "") or exc).lower()
        if "credit balance" in text or "billing" in text or "insufficient" in text:
            _fail(RuntimeError("Your connected AI account has no balance left. Add funds in your AI provider's billing settings (for Anthropic: Claude Console, Billing), then press Try again."))
        elif exc.status_code >= 500 or exc.status_code == 529:
            _fail(RuntimeError("The AI service is busy right now. Try again in a few minutes."))
        else:
            print(f"[explainer] API error {exc.status_code}: {str(exc)[:300]}", file=__import__("sys").stderr)
            _fail(RuntimeError("Your connected AI account couldn't start the explainer. Check its access and billing, then try again."))
    except anthropic.APIConnectionError:
        _fail(RuntimeError("Couldn't reach the AI service. Check the connection and try again."))
    except Exception as exc:  # noqa: BLE001
        _fail(exc)


@app.command()
def probe(input: str = typer.Argument(..., help="Local media file")):
    """Print media metadata (ffprobe) for a local file."""
    from .media import probe as probe_media

    _echo(probe_media(input).model_dump_json(indent=2))


@app.command()
def doctor():
    """Check the environment: ffmpeg/ffprobe, Python deps, face detector, LLM key."""
    _echo(f"reelforge {__version__}  (python {sys.version.split()[0]})")
    failed = False

    def check(label: str, fn, required: bool = True) -> None:
        nonlocal failed
        try:
            _echo(f"  [ok]   {label}: {fn()}")
        except Exception as exc:  # noqa: BLE001 - diagnostic surface
            failed = failed or required
            _echo(f"  [{'FAIL' if required else 'warn'}] {label}: {exc}")

    from .media import ffmpeg_bin, ffprobe_bin

    check("ffmpeg", ffmpeg_bin)
    check("ffprobe", ffprobe_bin)
    check("faster-whisper", lambda: __import__("faster_whisper").__version__)
    check("opencv", lambda: __import__("cv2").__version__)
    check("scenedetect", lambda: __import__("scenedetect").__version__, required=False)
    check("yt-dlp", lambda: __import__("yt_dlp").version.__version__, required=False)
    check("anthropic", lambda: __import__("anthropic").__version__, required=False)

    def detector():
        import cv2
        from .stages.reframe import make_detector
        kind, _ = make_detector(cv2)
        if not kind:
            raise RuntimeError("none (centred crops only). Add engine/models/*yunet*.onnx")
        return kind

    check("face detector", detector, required=False)
    cfg = Config.from_env()
    _echo(f"  llm: {cfg.llm_provider} ({cfg.llm_model}), "
          f"{'enabled' if cfg.llm_enabled else 'no key, heuristic-only'}")
    if failed:
        raise typer.Exit(code=1)


if __name__ == "__main__":
    app()


@app.command("sfx-bank")
def sfx_bank(
    out_dir: Path = typer.Option(None, "--out", help="Folder (default: the engine's assets/sfx)"),
    web_dir: Path = typer.Option(None, "--web", help="Also copy them here, for previews in the app"),
):
    """Render the sound-effect bank (FLAC) from the built-in synthesis."""
    import shutil

    from .media import ffmpeg_bin
    from .stages.sfx import build_bank

    made = build_bank(ffmpeg_bin(), out_dir)
    for f in made:
        if web_dir:
            web_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, web_dir / f.name)
        typer.echo(f"{f.name}  {f.stat().st_size // 1024} KB")


@app.command()
def voice(
    out: Path = typer.Option(..., "--out", help="Where to write the WAV"),
    text_file: Path = typer.Option(None, "--text-file", help="UTF-8 script file"),
    text: str = typer.Option(None, "--text", help="Script text (or use --text-file)"),
    voice_id: str = typer.Option("am_michael", "--voice"),
    speed: float = typer.Option(1.0, "--speed"),
    timings: Path = typer.Option(None, "--timings", help="Also write sentence timings as JSON"),
    bed: Path = typer.Option(None, "--bed", help="Optional audio/video to lay the voice over (ducked)"),
    mix_out: Path = typer.Option(None, "--mix-out", help="Where to write the mixed audio (with --bed)"),
    list_voices: bool = typer.Option(False, "--list", help="List the voices and exit"),
):
    """Voiceover: speak a script with a local voice model (no key, no credits)."""
    import json

    from . import voiceover as vo

    if list_voices:
        for k, (label, lang) in vo.VOICES.items():
            typer.echo(f"{k:12} {lang:6} {label}")
        return
    script = text_file.read_text(encoding="utf-8") if text_file else (text or "")
    t = vo.synthesize(script, out, voice=voice_id, speed=speed, log=lambda m: typer.echo(m, err=True))
    if timings:
        timings.write_text(json.dumps(t, ensure_ascii=False, indent=1), encoding="utf-8")
    if bed:
        vo.mix_under(bed, out, mix_out or out.with_suffix(".mix.m4a"))
    typer.echo(f"{out}  {len(t)} sentences  {t[-1]['end']:.1f}s")


@app.command("music-bed")
def music_bed(
    mood: str = typer.Option("calm", "--mood", help="calm | upbeat | dramatic"),
    out: Path = typer.Option(..., "--out", help="Where to write the WAV"),
):
    """Background music: RinDrow's own generated track for a mood (no key, nobody owns it)."""
    from . import music

    if mood not in music.MOODS:
        raise typer.BadParameter(f"mood must be one of {', '.join(music.MOODS)}")
    music.generate(mood, out)
    typer.echo(f"{out}")


@app.command("recap-script")
def recap_script(
    project_dir: Path = typer.Argument(..., help="An existing project output directory (transcribed)"),
    style: str = typer.Option("dramatic", "--style", help="dramatic | funny | explained | fast"),
    minutes: float = typer.Option(10, "--minutes", help="Narration length (1 to 20)"),
    language: str = typer.Option("English", "--language"),
    notes: str = typer.Option("", "--notes", help="Style wishes from the creator"),
    no_spoilers: bool = typer.Option(False, "--no-spoilers"),
):
    """Movie recap, step 1: the connected AI writes the narration (text only; one request)."""
    try:
        from .recap import STYLES, write_script
        if style not in STYLES:
            raise ValueError("Unknown style.")
        s = write_script(project_dir, Config.from_env(), style, minutes, language, notes, not no_spoilers)
        typer.echo(f"{len(s['lines'])} lines: {s['title']}")
    except Exception as exc:  # noqa: BLE001
        _fail(exc)


@app.command("recap-render")
def recap_render(
    project_dir: Path = typer.Argument(..., help="Project with recap/script.json"),
    voice_id: str = typer.Option("am_michael", "--voice"),
    speed: float = typer.Option(1.0, "--speed"),
):
    """Movie recap, step 2: voice the script locally, cut the film to it, mix (no AI, no credits)."""
    try:
        from .recap import assemble
        out = assemble(project_dir, voice=voice_id, speed=speed, log=lambda m: typer.echo(m))
        typer.echo(str(out))
    except Exception as exc:  # noqa: BLE001
        _fail(exc)
