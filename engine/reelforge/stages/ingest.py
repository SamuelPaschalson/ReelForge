"""Stage 1: ingest.

Accepts a local media file or a URL. For URLs we download with yt-dlp (the user
is responsible for having the rights: see SPEC Section 10). The original media
is never modified; local files are referenced in place.

URL downloads are bounded *before* downloading: duration, file size and
resolution caps (a 10-hour 4K stream would otherwise fill the disk), and live
streams / playlists are refused.
"""

from __future__ import annotations

from pathlib import Path
from typing import Callable

from ..config import Config
from ..media import probe
from ..schemas import SourceMedia

ProgressFn = Callable[[str], None]

_URL_PREFIXES = ("http://", "https://")
MEDIA_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"}


def is_url(value: str) -> bool:
    return value.lower().startswith(_URL_PREFIXES)


def ingest(input_str: str, project_dir: Path, cfg: Config | None = None,
           progress: ProgressFn | None = None) -> SourceMedia:
    cfg = cfg or Config()
    project_dir.mkdir(parents=True, exist_ok=True)
    if is_url(input_str):
        source = _ingest_url(input_str, project_dir, cfg, progress)
    else:
        source = _ingest_file(input_str)
    if not source.has_audio:
        raise ValueError("This file has no audio track. ReelForge needs speech to find clips.")
    if source.duration <= 0:
        raise ValueError("Could not read the media duration. The file may be corrupt.")
    if source.duration > cfg.max_source_s:
        raise ValueError(
            f"Source is {source.duration / 3600:.1f} h; the limit is "
            f"{cfg.max_source_s / 3600:.1f} h (REELFORGE_MAX_SOURCE_S)."
        )
    return source


def _ingest_file(input_str: str) -> SourceMedia:
    path = Path(input_str).expanduser()
    if not path.exists():
        raise FileNotFoundError(f"Input file not found: {path}")
    if path.suffix.lower() not in MEDIA_EXTS:
        raise ValueError(f"Unsupported file type '{path.suffix}'. Supported: {sorted(MEDIA_EXTS)}")
    source = probe(path)
    source.source_kind = "upload"
    source.title = path.stem
    return source


def _ingest_url(url: str, project_dir: Path, cfg: Config, progress: ProgressFn | None) -> SourceMedia:
    existing = _find_downloaded(project_dir)
    if existing is not None:  # resumed run: never download twice
        source = probe(existing)
        source.source_kind = "url"
        source.source_url = url
        return source

    try:
        import yt_dlp  # imported lazily so file-only runs don't need it
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("yt-dlp is required for URL ingestion: pip install yt-dlp") from exc

    h = cfg.max_download_height
    base_opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "restrictfilenames": True,
        "socket_timeout": 30,
        "retries": 5,
        "fragment_retries": 5,
    }
    # yt-dlp needs FFmpeg to merge video+audio but only looks on PATH. Point it
    # at the FFmpeg the engine already resolved (e.g. a WinGet install).
    # (From the web_dashboard branch.)
    try:
        from ..media import ffmpeg_bin
        base_opts["ffmpeg_location"] = str(Path(ffmpeg_bin()).parent)
    except Exception:
        pass  # fall back to PATH
    with yt_dlp.YoutubeDL(base_opts) as ydl:
        info = ydl.extract_info(url, download=False)
    if info is None:
        raise RuntimeError("Could not read that link.")
    if info.get("_type") == "playlist":
        raise ValueError("Playlists aren't supported. Paste a link to a single video.")
    if info.get("is_live"):
        raise ValueError("Live streams can't be clipped until they've finished.")
    duration = info.get("duration") or 0
    if duration and duration > cfg.max_source_s:
        raise ValueError(
            f"That video is {duration / 3600:.1f} h; the limit is {cfg.max_source_s / 3600:.1f} h."
        )

    last_pct = [-10]

    def hook(d: dict) -> None:
        if d.get("status") != "downloading" or not progress:
            return
        total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
        if total:
            pct = int(100 * (d.get("downloaded_bytes") or 0) / total)
            if pct >= last_pct[0] + 10:
                last_pct[0] = pct
                progress(f"download progress {pct}%")

    opts = {
        **base_opts,
        "outtmpl": str(project_dir / "source.%(ext)s"),
        "format": (
            f"bv*[height<={h}][ext=mp4]+ba[ext=m4a]/bv*[height<={h}]+ba/"
            f"b[height<={h}]/bv*+ba/b"
        ),
        "merge_output_format": "mp4",
        "max_filesize": cfg.max_download_mb * 1024 * 1024,
        "progress_hooks": [hook],
    }
    if progress:
        progress(f"downloading: {(info.get('title') or url)[:80]}")
    with yt_dlp.YoutubeDL(opts) as ydl:
        ydl.download([url])

    downloaded = _find_downloaded(project_dir)
    if downloaded is None:
        raise RuntimeError(
            "Download produced no file (it may exceed the size limit "
            f"of {cfg.max_download_mb} MB, or the site blocked it)."
        )

    source = probe(downloaded)
    source.source_kind = "url"
    source.source_url = url
    source.title = info.get("title")
    return source


def _find_downloaded(project_dir: Path) -> Path | None:
    candidates = sorted(
        (p for p in project_dir.glob("source.*")
         if p.suffix.lower() in MEDIA_EXTS and ".part" not in p.name),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    return candidates[0] if candidates else None
