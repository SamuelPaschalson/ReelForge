"""Stage 1: ingest.

Accepts a local media file or a URL. For URLs we download with yt-dlp (the user
is responsible for having the rights: see SPEC Section 10). The original media
is never modified; local files are referenced in place.

URL downloads are bounded *before* downloading: duration, file size and
resolution caps (a 10-hour 4K stream would otherwise fill the disk), and live
streams / playlists are refused.
"""

from __future__ import annotations

import io
import os
import re
import time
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
        raise ValueError("This file has no audio track. RinDrow needs speech to find clips.")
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
        "noprogress": True,
        "noplaylist": True,
        "restrictfilenames": True,
        "socket_timeout": 30,
        # Connections to YouTube drop mid-download (WinError 10054, resets):
        # retry patiently with growing pauses, and always continue the .part file.
        "retries": 15,
        "fragment_retries": 15,
        "file_access_retries": 5,
        "retry_sleep_functions": {"http": _backoff, "fragment": _backoff, "file_access": _backoff},
        "continuedl": True,
    }
    # yt-dlp needs FFmpeg to merge video+audio but only looks on PATH. Point it
    # at the FFmpeg the engine already resolved (e.g. a WinGet install).
    # (From the web_dashboard branch.)
    try:
        from ..media import ffmpeg_bin
        base_opts["ffmpeg_location"] = str(Path(ffmpeg_bin()).parent)
    except Exception:
        pass  # fall back to PATH
    opts = {
        **base_opts,
        "outtmpl": str(project_dir / "source.%(ext)s"),
        "format": download_format(h),
        "merge_output_format": "mp4",
        "max_filesize": cfg.max_download_mb * 1024 * 1024,
        # Plain HTTPS downloads in 10 MB ranges dodge YouTube's per-request
        # throttling; fragments (HLS fallback) are fetched in parallel.
        "http_chunk_size": 10 * 1024 * 1024,
        "concurrent_fragment_downloads": 4,
    }
    # One metadata request: checks the link and resolves which streams will
    # be fetched (and their sizes) before a single byte is downloaded.
    # Server IPs get YouTube's "confirm you're not a bot" check. An admin can
    # add a proxy and/or a cookies.txt (Admin > Platforms); cookies are handed
    # over in memory only, never written to disk.
    cookies = os.environ.get("REELFORGE_YTDLP_COOKIES") or ""
    # Try several ways in turn (like the big downloader sites): the configured
    # player clients, then other YouTube clients, then the proxy. The first one
    # that reads the link is also used for the download.
    info = None
    last_exc: Exception | None = None
    for attempt_opts in download_strategies(opts):
        try:
            with yt_dlp.YoutubeDL(_with_cookies(attempt_opts, cookies)) as ydl:
                info = ydl.extract_info(url, download=False)
            opts = attempt_opts
            break
        except yt_dlp.utils.DownloadError as exc:
            last_exc = exc
            if not _is_blocked(str(exc)):
                raise
            if progress:
                progress("downloading: the site blocked one method, trying another")
    if info is None and last_exc is not None:
        raise last_exc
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

    # Progress covers video + audio as one bar; half-downloads of a stream we
    # no longer pick are removed (they can be GBs).
    parts = info.get("requested_formats") or [info]
    sizes = [f.get("filesize") or f.get("filesize_approx") or 0 for f in parts]
    total = sum(sizes) if all(sizes) else 0
    if total > cfg.max_download_mb * 1024 * 1024:
        raise ValueError(
            f"That video is about {_fmt_bytes(total)} to download; the limit is "
            f"{_fmt_bytes(cfg.max_download_mb * 1024 * 1024)}."
        )
    _drop_stale_partials(project_dir, {str(f.get("format_id")) for f in parts})

    tracker = DownloadProgress(total, progress)
    opts["progress_hooks"] = [tracker.hook]
    if progress:
        progress(f"downloading: {(info.get('title') or url)[:80]}")
    # If yt-dlp still gives up on a dropped connection, resume the partial
    # file a few more times before failing the job.
    for attempt in range(4):
        try:
            with yt_dlp.YoutubeDL(_with_cookies(opts, cookies)) as ydl:
                ydl.download([url])
            break
        except yt_dlp.utils.DownloadError as exc:
            if attempt == 3 or not _is_network_drop(str(exc)):
                raise
            wait = (10, 30, 60)[attempt]
            if progress:
                progress(f"downloading: connection dropped, resuming in {wait}s")
            time.sleep(wait)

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


_NET_DROP = re.compile(r"10054|10053|10060|forcibly closed|Connection reset|Connection aborted|timed out|"
                       r"IncompleteRead|RemoteDisconnected|Broken pipe|EOF occurred|Temporary failure", re.I)


def _is_network_drop(msg: str) -> bool:
    return bool(_NET_DROP.search(msg))


def _backoff(n: int) -> float:
    """Pause before retry n: 2, 4, 8 ... up to 30 seconds."""
    return float(min(30, 2 ** max(1, n)))


# The site refused this way of asking (bot check, 403, sign-in): another may work.
_BLOCKED = re.compile(r"confirm you.?re not a bot|Sign in to confirm|HTTP Error 403|Forbidden|"
                      r"Requested format is not available|player response|PO Token|po_token", re.I)


def _is_blocked(msg: str) -> bool:
    return bool(_BLOCKED.search(msg))


def download_strategies(base: dict) -> list[dict]:
    """Ways to read a link, cheapest first.

    1. As configured (player-client override, proof-of-origin token helper).
    2. Other YouTube player clients (different clients get different checks).
    3. The same through the residential proxy, if one is set (costs money, so last).
    """
    env = os.environ.get
    configured = [c.strip() for c in (env("REELFORGE_YTDLP_PLAYER_CLIENT") or "").split(",") if c.strip()]
    pot = (env("REELFORGE_YTDLP_POT_URL") or "").strip()
    proxy = (env("REELFORGE_YTDLP_PROXY") or "").strip()

    def with_clients(clients: list[str] | None) -> dict:
        args: dict = {}
        if clients:
            args["youtube"] = {"player_client": clients}
        if pot:  # bgutil proof-of-origin token helper (yt-dlp plugin)
            args["youtubepot-bgutilhttp"] = {"base_url": [pot]}
        out = dict(base)
        if args:
            out["extractor_args"] = args
        return out

    client_sets = [configured or None, ["tv", "web_safari"], ["mweb", "ios"]]
    seen, plans = set(), []
    for cs in client_sets:
        key = tuple(cs or ())
        if key in seen:
            continue
        seen.add(key)
        plans.append(with_clients(cs))
    if proxy:
        plans += [{**p, "proxy": proxy} for p in plans[:2]]
    return plans


def _with_cookies(opts: dict, cookies: str) -> dict:
    """A fresh in-memory cookie file per yt-dlp instance (it reads from the start)."""
    if not cookies.strip():
        return opts
    text = cookies.replace("\r\n", "\n")
    if not text.lstrip().startswith("# "):
        text = "# Netscape HTTP Cookie File\n" + text
    return {**opts, "cookiefile": io.StringIO(text)}


def download_format(h: int) -> str:
    """yt-dlp format choice: H.264 over plain HTTPS first.

    YouTube also offers "Premium"/HLS (m3u8) streams at 2-3x the bitrate, cut
    into thousands of fragments: a 3 h talk is 5.5 GB that way versus 2.2 GB
    as one H.264 file, and slower per byte. H.264 also decodes fastest in the
    rest of the pipeline. Anything else stays as a fallback.
    """
    http = "[protocol^=http]"
    return (
        f"bv*[height<={h}][vcodec^=avc1]{http}+ba[ext=m4a]{http}/"
        f"bv*[height<={h}]{http}+ba{http}/"
        f"b[height<={h}]{http}/"
        f"bv*[height<={h}]+ba/b[height<={h}]/bv*+ba/b"
    )


def _drop_stale_partials(project_dir: Path, keep_ids: set[str]) -> None:
    """Remove half-downloaded streams of a format we no longer pick (they can be GBs)."""
    for p in project_dir.glob("source.*"):
        if not (p.name.endswith(".part") or p.name.endswith(".ytdl") or ".part-Frag" in p.name):
            continue
        fid = p.name.split(".")[1] if p.name.count(".") >= 2 else ""
        if fid.startswith("f") and fid[1:] in keep_ids:
            continue  # same stream: yt-dlp resumes it
        try:
            p.unlink()
        except OSError:
            pass


def _fmt_bytes(n: float) -> str:
    return f"{n / 1024 ** 3:.2f} GB" if n >= 1024 ** 3 else f"{n / 1024 ** 2:.0f} MB"


def _fmt_eta(s: float) -> str:
    if s >= 3600:
        return f"about {int(s // 3600)} h {int(s % 3600 // 60)} min left"
    if s >= 90:
        return f"about {round(s / 60)} min left"
    return "less than a minute left"


class DownloadProgress:
    """One progress bar across the video and audio streams, with size, speed and ETA.

    Emits `download progress P% <done> of <total>, <speed>, <eta>` at most every
    2 s (or each whole percent change of 2+), so the UI never sits at 0% while
    a big file is coming down.
    """

    def __init__(self, total: int, progress: ProgressFn | None, clock=None):
        import time
        self.total = total
        self.progress = progress
        self.clock = clock or time.monotonic
        self.finished = 0  # bytes of streams already complete
        self.current: dict[str, int] = {}
        self.last_pct = -2
        self.last_t = -1e9
        self.samples: list[tuple[float, int]] = []  # (time, bytes) for a steady speed

    def hook(self, d: dict) -> None:
        name = d.get("filename") or d.get("tmpfilename") or ""
        if d.get("status") == "finished":
            self.finished += d.get("total_bytes") or d.get("downloaded_bytes") or self.current.get(name, 0)
            self.current.pop(name, None)
            return
        if d.get("status") != "downloading" or not self.progress:
            return
        self.current[name] = d.get("downloaded_bytes") or 0
        done = self.finished + sum(self.current.values())
        total = self.total
        if not total:  # sizes unknown up front: this stream's own estimate, or fragments
            total = self.finished + (d.get("total_bytes") or d.get("total_bytes_estimate") or 0)
        if total and done <= total:
            pct = int(100 * done / total)
        elif d.get("fragment_count"):
            pct = int(100 * (d.get("fragment_index") or 0) / d["fragment_count"])
        else:
            pct = 0
        now = self.clock()
        # Speed over the last ~8 s: yt-dlp's own figure restarts with every
        # 10 MB chunk and swings between KB/s and 10 MB/s.
        self.samples.append((now, done))
        while len(self.samples) > 2 and now - self.samples[1][0] >= 8:
            self.samples.pop(0)
        t0, b0 = self.samples[0]
        speed = (done - b0) / (now - t0) if now - t0 >= 1 else None
        if pct < self.last_pct + 2 and now - self.last_t < 2:
            return
        self.last_pct, self.last_t = pct, now
        bits = []
        if total:
            bits.append(f"{_fmt_bytes(done)} of {_fmt_bytes(total)}")
        if speed:
            bits.append(f"{speed / 1024 ** 2:.1f} MB/s")
            if total and total > done:
                bits.append(_fmt_eta((total - done) / speed))
        self.progress(f"download progress {min(pct, 99)}% " + ", ".join(bits))


_STREAM_PIECE = re.compile(r"^source\.f[\w-]+\.", re.I)


def _find_downloaded(project_dir: Path) -> Path | None:
    """The finished download: source.<ext>. Never a per-stream piece such as
    source.f136.mp4 (video only, waiting to be joined with its audio)."""
    candidates = sorted(
        (p for p in project_dir.glob("source.*")
         if p.suffix.lower() in MEDIA_EXTS and ".part" not in p.name and not _STREAM_PIECE.match(p.name)),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    return candidates[0] if candidates else None
