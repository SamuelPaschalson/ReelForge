"""Command-line interface.

    reelforge run <input> [--model small] [--work-dir out] [--no-resume]
    reelforge probe <input>
    reelforge doctor

<input> is a local media file or a video URL.
"""

from __future__ import annotations

from pathlib import Path

import typer

from . import __version__
from .config import Config

app = typer.Typer(add_completion=False, help="ReelForge Core Clip Engine")


def _echo(msg: str) -> None:
    typer.echo(msg)


@app.command()
def run(
    input: str = typer.Argument(..., help="Local media file or video URL"),
    work_dir: Path = typer.Option(Path("out"), "--work-dir", help="Output root"),
    model: str = typer.Option(None, "--model", help="Whisper model (tiny|base|small|medium|large-v3)"),
    language: str = typer.Option(None, "--language", help="Force language (else auto-detect)"),
    n: int = typer.Option(None, "--n", help="Target number of clips"),
    min_s: float = typer.Option(None, "--min", help="Min clip length (seconds)"),
    max_s: float = typer.Option(None, "--max", help="Max clip length (seconds)"),
    aspect: str = typer.Option(None, "--aspect", help="Output aspect (9:16|4:5|1:1|16:9)"),
    caption_style: str = typer.Option(None, "--caption-style", help="bold_center|clean_lower"),
    caption_config: str = typer.Option(None, "--caption-config", help="JSON brand-kit caption overrides"),
    denoise: bool = typer.Option(False, "--denoise/--no-denoise", help="Reduce background noise"),
    trim_silence: bool = typer.Option(False, "--trim-silence/--no-trim-silence", help="Trim dead air at clip edges"),
    render: bool = typer.Option(True, "--render/--no-render", help="Render clips (reframe+captions+export)"),
    resume: bool = typer.Option(True, "--resume/--no-resume", help="Reuse cached transcript/analysis"),
    project: str = typer.Option(None, "--project", help="Deterministic project id (output dir name)"),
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
    if max_s:
        cfg.max_clip_s = max_s
    if aspect:
        cfg.aspect = aspect
    if caption_style:
        cfg.caption_style_id = caption_style
    if caption_config:
        import json as _json
        try:
            cfg.caption_config = _json.loads(caption_config)
        except ValueError:
            _echo("warning: --caption-config was not valid JSON; ignoring")
    cfg.denoise = denoise
    cfg.trim_silence = trim_silence

    from .pipeline import run_pipeline

    manifest = run_pipeline(input, cfg, progress=_echo, resume=resume, render=render, project_name=project)

    _echo("")
    _echo("=" * 64)
    _echo(f"  Project    : {manifest.project}")
    _echo(f"  Output     : {manifest.project_dir}")
    _echo(f"  Language   : {manifest.language}")
    _echo(f"  Words      : {manifest.n_words}   Sentences: {manifest.n_sentences}")
    _echo(f"  Candidates : {manifest.n_candidates}   Selected: {manifest.n_selected}")
    _echo("-" * 64)
    if render:
        for clip in manifest.clips:
            mark = "OK " if (clip.qa and clip.qa.passed) else "XX "
            reasons = ""
            if clip.qa and not clip.qa.passed:
                reasons = "  <- " + "; ".join(clip.qa.reasons)
            _echo(f"  [{mark}] {clip.id}  {clip.status:<9} {clip.path or ''}{reasons}")
    else:
        _print_selected(manifest.candidates_json)
    _echo("=" * 64)


def _print_selected(candidates_json: str | None) -> None:
    if not candidates_json:
        return
    import json

    data = json.loads(Path(candidates_json).read_text(encoding="utf-8"))
    selected = [c for c in data if c.get("selected")]
    selected.sort(key=lambda c: c["scores"]["final"], reverse=True)
    for c in selected:
        start, end = c["start"], c["end"]
        score = c["scores"]["final"]
        text = c["transcript"]
        preview = (text[:60] + "...") if len(text) > 60 else text
        _echo(f"  {c['id']}  {start:7.1f}-{end:7.1f}s  score={score:.3f}  {preview}")


@app.command()
def probe(input: str = typer.Argument(..., help="Local media file")):
    """Print media metadata (ffprobe) for a local file."""
    from .media import probe as probe_media

    source = probe_media(input)
    _echo(source.model_dump_json(indent=2))


@app.command()
def doctor():
    """Check the environment: ffmpeg/ffprobe, faster-whisper, yt-dlp, LLM key."""
    _echo(f"reelforge {__version__}")

    def check(label: str, fn) -> None:
        try:
            _echo(f"  [ok]   {label}: {fn()}")
        except Exception as exc:  # noqa: BLE001 - diagnostic surface
            _echo(f"  [FAIL] {label}: {exc}")

    from .media import ffmpeg_bin, ffprobe_bin

    check("ffmpeg", ffmpeg_bin)
    check("ffprobe", ffprobe_bin)
    check("faster-whisper", lambda: __import__("faster_whisper").__name__ + " importable")
    check("yt-dlp", lambda: __import__("yt_dlp").version.__version__)

    cfg = Config.from_env()
    _echo(f"  llm provider: {cfg.llm_provider} ({cfg.llm_model}) — "
          f"{'enabled' if cfg.llm_enabled else 'no key, heuristic-only'}")


if __name__ == "__main__":
    app()
