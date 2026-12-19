"""Runtime configuration for the engine.

All settings have sensible defaults and can be overridden by environment
variables (optionally loaded from a local .env). Nothing here requires an API
key: the engine runs fully local. An LLM key only unlocks the smarter
clip-scoring path (default provider: Claude).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

ENGINE_ROOT = Path(__file__).resolve().parents[1]


def _load_dotenv(path: Path) -> None:
    """Minimal .env loader (no dependency). Does not overwrite real env vars."""
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.split(" #", 1)[0].strip().strip('"').strip("'")
        if key:
            os.environ.setdefault(key, value)


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.environ[name])
    except (KeyError, ValueError):
        return default


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ[name])
    except (KeyError, ValueError):
        return default


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass
class Config:
    # --- paths ---
    work_dir: Path = Path("out")

    # --- transcription (faster-whisper) ---
    whisper_model: str = "small"          # tiny|base|small|medium|large-v3
    whisper_device: str = "cpu"
    whisper_compute_type: str = "int8"    # int8 is the good CPU default
    language: str | None = None           # None = auto-detect
    # Face detector: auto (SCRFD tier matched to the speech model) | yunet |
    # scrfd_500m | scrfd_2.5g | scrfd_10g.
    face_model: str = "auto"

    # --- ingest limits (URL downloads) ---
    max_source_s: float = 4 * 3600.0      # refuse sources longer than this
    max_download_mb: int = 4096
    max_download_height: int = 1080       # no point fetching 4K for 1080p output

    # --- clip selection ---
    min_clip_s: float = 15.0
    max_clip_s: float = 90.0
    target_clips: int = 12
    lead_pad_s: float = 0.12              # breathing room before the first word
    tail_pad_s: float = 0.35              # ...and after the last word

    # --- render ---
    aspect: str = "9:16"
    caption_style_id: str = "bold_center"
    reframe_mode: str = "auto"            # auto|crop|fit|split|smart
    layout_lock: str = "auto"             # smart: auto (mix) | solo | duo | reaction | context | trio
    borders: str = "none"                 # smart: none | line | gap
    layout_strict: bool = False           # smart: True = stay on the chosen layout; False = prefer it, still switch
    normalize_audio: bool = True
    hook_title: bool = True               # title card over the opening seconds
    progress_bar: bool = False
    watermark: str | None = None
    watermark_image: str | None = None     # "reelforge" (our logo) or a path to the user's logo
    watermark_position: str = "smart"
    watermark_motion: str = "static"
    watermark_every: float = 6.0
    watermark_opacity: float = 0.8
    burn_captions: bool = True
    sfx: str = "off"                       # off | subtle | punchy
    mirror: bool = False                   # flip the picture left-right (captions stay readable)
    ai_captions: bool = True               # AI checks captions for misheard words (needs an AI key)
    max_edit: bool = False                 # high-energy edit: punch-ins on every spoken line
    smart_cuts: bool = False               # cut, speed up or keep each pause inside a clip
    cold_open: bool = False                # Hook Engine: open each clip on its most gripping line
    pace: bool = False                     # Pace Tightener: cut fillers (um, uh), stutters and dead air
    broll: str = "off"                     # off | light | more: stock-footage cutaways (stages/broll.py)
    music: str = "off"                     # off | auto | calm | upbeat | dramatic | <library track id> (music.py)
    grade: str | None = None               # colour look: cinematic | vivid | moody | warm (None: as shot)
    vocabulary: str | None = None          # names/brands to spell right ("Makiyejon, RinDrow")
    caption_y: float | None = None         # caption centre, 0 = top .. 1 = bottom (None: the style's)
    caption_scale: float | None = None     # caption size x the style's own (styles.CAPTION_SIZES)
    caption_animation: str | None = None   # pop|bounce|flip|fade|karaoke|typewriter|none (None: the style's)
    brand_kit: dict | None = None          # caption designer output (see styles.style_from_brand)
    overlays: dict | None = None           # brand kit overlays (Pro): nowPlaying / stickers / outro
    fade_out: bool = True                  # end every clip with a short fade instead of a hard cut
    loop_end: bool = False                 # Loop Ender: the end blends into the first frame (seamless replays)
    denoise: bool = False                  # background-noise reduction (FFmpeg afftdn)
    trim_silence: bool = True              # snap clip edges to the first/last spoken word
    caption_lang: str | None = None        # burn captions translated into this language (needs LLM)
    fill: bool = False                     # user asked for the full count: add extra picks if short
    length_auto: bool = True               # False when the user chose the clip length band
    # --- "split into parts" mode: the whole video as Part 1..N ---
    mode: str = "clips"                    # clips (best moments) | parts (sequential split)
    part_len_s: float = 300.0              # target length of each part
    part_max_s: float | None = None        # hard limit per part (platform cap); default +15%
    part_label: bool = False               # "Part 1 of 4" card instead of the part's hook (loses feed viewers)
    clean_metadata: bool = True            # strip source metadata from every export
    creator: str | None = None             # written into each export as its artist/author
    # --- "movie recap" mode: one narrated recap of the whole video ---
    recap_style: str = "dramatic"          # dramatic | funny | explained | fast
    recap_minutes: float = 10.0            # narration length
    recap_voice: str = "am_michael"        # voiceover.VOICES id
    recap_language: str = "English"
    recap_spoilers: bool = True
    recap_dub: bool = False                 # translate an existing recap script instead of writing one
    recap_strength: str = "standard"          # standard | strong | commentary (analysis first, film under 20%)
    recap_notes: str | None = None
    recap_clean_copy: bool = True          # also render <clip>.clean.mp4 (no captions, cards or logo) to cut into Shorts

    # --- LLM scoring (optional; default provider Claude) ---
    llm_provider: str = "claude"
    llm_model: str = "claude-haiku-5-5"   # cheap/fast model is right for bulk scoring
    llm_top_k: int = 36                   # diverse candidates sent for scoring
    anthropic_api_key: str | None = None
    gemini_api_key: str | None = None
    llm_fallback: str | None = None        # other provider to switch to if the first fails
    llm_fallback_model: str | None = None
    heuristic_weight: float = 0.4
    llm_weight: float = 0.6
    instruction: str | None = None        # prompt-driven mode: "find the funny bits"

    @classmethod
    def from_env(cls, work_dir: Path | None = None) -> "Config":
        _load_dotenv(Path.cwd() / ".env")
        _load_dotenv(ENGINE_ROOT / ".env")

        cfg = cls(
            work_dir=Path(os.environ.get("REELFORGE_WORK_DIR", "out")),
            whisper_model=os.environ.get("REELFORGE_WHISPER_MODEL", "small"),
            whisper_device=os.environ.get("REELFORGE_WHISPER_DEVICE", "cpu"),
            whisper_compute_type=os.environ.get("REELFORGE_WHISPER_COMPUTE", "int8"),
            language=os.environ.get("REELFORGE_LANGUAGE") or None,
            face_model=os.environ.get("REELFORGE_FACE_MODEL", "auto"),
            ai_captions=_env_bool("REELFORGE_AI_CAPTIONS", True),
            max_source_s=_env_float("REELFORGE_MAX_SOURCE_S", 4 * 3600.0),
            max_download_mb=_env_int("REELFORGE_MAX_DOWNLOAD_MB", 4096),
            max_download_height=_env_int("REELFORGE_MAX_DOWNLOAD_HEIGHT", 1080),
            min_clip_s=_env_float("REELFORGE_MIN_CLIP_S", 15.0),
            max_clip_s=_env_float("REELFORGE_MAX_CLIP_S", 90.0),
            target_clips=_env_int("REELFORGE_TARGET_CLIPS", 12),
            aspect=os.environ.get("REELFORGE_ASPECT", "9:16"),
            caption_style_id=os.environ.get("REELFORGE_CAPTION_STYLE", "bold_center"),
            reframe_mode=os.environ.get("REELFORGE_REFRAME", "auto"),
            hook_title=_env_bool("REELFORGE_HOOK_TITLE", True),
            progress_bar=_env_bool("REELFORGE_PROGRESS_BAR", False),
            watermark=os.environ.get("REELFORGE_WATERMARK") or None,
            creator=(os.environ.get("REELFORGE_CREATOR") or "").strip()[:80] or None,
            llm_provider=os.environ.get("REELFORGE_LLM_PROVIDER", "claude").lower(),
            llm_model=os.environ.get("REELFORGE_LLM_MODEL") or (
                os.environ.get("REELFORGE_GEMINI_MODEL", "gemini-flash-latest")
                if os.environ.get("REELFORGE_LLM_PROVIDER", "claude").lower() == "gemini"
                else os.environ.get("REELFORGE_CLAUDE_MODEL", "claude-haiku-5-5")
            ),
            llm_top_k=_env_int("REELFORGE_LLM_TOP_K", 36),
            anthropic_api_key=os.environ.get("ANTHROPIC_API_KEY") or None,
            gemini_api_key=os.environ.get("GEMINI_API_KEY") or None,
            llm_fallback=(os.environ.get("REELFORGE_LLM_FALLBACK") or "").lower() or None,
            llm_fallback_model=os.environ.get("REELFORGE_LLM_FALLBACK_MODEL") or None,
            heuristic_weight=_env_float("REELFORGE_HEURISTIC_WEIGHT", 0.4),
            llm_weight=_env_float("REELFORGE_LLM_WEIGHT", 0.6),
        )
        if work_dir is not None:
            cfg.work_dir = work_dir
        return cfg

    def validate(self) -> None:
        """Fail fast on nonsense instead of deep inside a stage."""
        if self.min_clip_s <= 0 or self.max_clip_s <= self.min_clip_s:
            raise ValueError(
                f"invalid clip length band: min={self.min_clip_s} max={self.max_clip_s}"
            )
        if self.mode not in {"clips", "parts", "recap", "story"}:
            raise ValueError(f"mode must be clips|parts|recap|story, got {self.mode!r}")
        if self.mode == "parts" and not (10 <= self.part_len_s <= 3 * 3600):
            raise ValueError("part length must be between 10 seconds and 3 hours")
        if self.target_clips < 1:
            raise ValueError("target_clips must be >= 1")
        if self.reframe_mode not in {"auto", "crop", "fit", "split", "smart"}:
            raise ValueError(f"reframe_mode must be auto|crop|fit|split|smart, got {self.reframe_mode!r}")

    @property
    def llm_enabled(self) -> bool:
        """True when the selected provider, or its backup, has a usable API key."""
        return self.has_key(self.llm_provider) or (bool(self.llm_fallback) and self.has_key(self.llm_fallback))

    def has_key(self, provider: str | None) -> bool:
        if provider == "claude":
            return bool(self.anthropic_api_key)
        if provider == "gemini":
            return bool(self.gemini_api_key)
        return False
