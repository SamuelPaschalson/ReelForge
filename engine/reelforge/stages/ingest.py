"""Stage 1 — ingest.

Accepts a local media file or a URL. For URLs we download with yt-dlp (the user
is responsible for having the rights — see SPEC Section 10). The original media
is never modified; local files are referenced in place.
"""

from __future__ import annotations

from pathlib import Path

from ..media import probe
from ..schemas import SourceMedia

_URL_PREFIXES = ("http://", "https://")
_MEDIA_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".mp3", ".wav", ".m4a", ".aac"}


def is_url(value: str) -> bool:
    return value.lower().startswith(_URL_PREFIXES)


def ingest(input_str: str, project_dir: Path) -> SourceMedia:
    project_dir.mkdir(parents=True, exist_ok=True)
    if is_url(input_str):
        source = _ingest_url(input_str, project_dir)
    else:
        source = _ingest_file(input_str)
    return source


def _ingest_file(input_str: str) -> SourceMedia:
    path = Path(input_str).expanduser()
    if not path.exists():
        raise FileNotFoundError(f"Input file not found: {path}")
    if path.suffix.lower() not in _MEDIA_EXTS:
        raise ValueError(
            f"Unsupported file type '{path.suffix}'. Supported: {sorted(_MEDIA_EXTS)}"
        )
    source = probe(path)
    source.source_kind = "upload"
    return source


def _ingest_url(url: str, project_dir: Path) -> SourceMedia:
    try:
        import yt_dlp  # imported lazily so file-only runs don't need it
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError(
            "yt-dlp is required for URL ingestion. Install with: pip install yt-dlp"
        ) from exc

    out_tmpl = str(project_dir / "source.%(ext)s")
    ydl_opts = {
        "outtmpl": out_tmpl,
        "format": "bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b",
        "merge_output_format": "mp4",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "restrictfilenames": True,
    }
    # yt-dlp needs FFmpeg to merge separate video+audio streams, but it only
    # looks on PATH. Point it at the same FFmpeg our engine already resolves
    # (e.g. the WinGet install), so link downloads work without PATH changes.
    try:
        from ..media import ffmpeg_bin
        ydl_opts["ffmpeg_location"] = str(Path(ffmpeg_bin()).parent)
    except Exception:
        pass  # fall back to PATH; yt-dlp will report if it still can't find it
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        ydl.extract_info(url, download=True)

    downloaded = _find_downloaded(project_dir)
    if downloaded is None:
        raise RuntimeError("yt-dlp reported success but no source file was found.")

    source = probe(downloaded)
    source.source_kind = "url"
    source.source_url = url
    return source


def _find_downloaded(project_dir: Path) -> Path | None:
    candidates = sorted(
        (p for p in project_dir.glob("source.*") if p.suffix.lower() in _MEDIA_EXTS),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    return candidates[0] if candidates else None
