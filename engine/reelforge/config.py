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
        value = value.strip().strip('"').strip("'")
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


@dataclass
class Config:
    # --- paths ---
    work_dir: Path = Path("out")

    # --- transcription (faster-whisper) ---
    whisper_model: str = "small"          # tiny|base|small|medium|large-v3
    whisper_device: str = "cpu"           # no GPU on dev machine
    whisper_compute_type: str = "int8"    # int8 is the good CPU default
    language: str | None = None           # None = auto-detect

    # --- clip selection ---
    min_clip_s: float = 15.0
    max_clip_s: float = 90.0
    target_clips: int = 12

    # --- render ---
    aspect: str = "9:16"
    caption_style_id: str = "bold_center"
    caption_config: dict | None = None  # custom brand-kit caption overrides (per job)
    normalize_audio: bool = True
    denoise: bool = False        # background-noise reduction (ffmpeg afftdn)
    trim_silence: bool = False   # tighten each clip's edges to speech

    # --- LLM scoring (optional; default provider Claude) ---
    llm_provider: str = "claude"          # claude|openai|gemini
    llm_model: str = "claude-haiku-5-5"   # cheap/fast model is right for scoring
    anthropic_api_key: str | None = None
    heuristic_weight: float = 0.4
    llm_weight: float = 0.6

    @classmethod
    def from_env(cls, work_dir: Path | None = None) -> "Config":
        # Load .env from CWD and from the engine dir if present.
        _load_dotenv(Path.cwd() / ".env")
        _load_dotenv(Path(__file__).resolve().parents[1] / ".env")

        cfg = cls(
            work_dir=Path(os.environ.get("REELFORGE_WORK_DIR", "out")),
            whisper_model=os.environ.get("REELFORGE_WHISPER_MODEL", "small"),
            whisper_device=os.environ.get("REELFORGE_WHISPER_DEVICE", "cpu"),
            whisper_compute_type=os.environ.get("REELFORGE_WHISPER_COMPUTE", "int8"),
            language=os.environ.get("REELFORGE_LANGUAGE") or None,
            min_clip_s=_env_float("REELFORGE_MIN_CLIP_S", 15.0),
            max_clip_s=_env_float("REELFORGE_MAX_CLIP_S", 90.0),
            target_clips=_env_int("REELFORGE_TARGET_CLIPS", 12),
            aspect=os.environ.get("REELFORGE_ASPECT", "9:16"),
            caption_style_id=os.environ.get("REELFORGE_CAPTION_STYLE", "bold_center"),
            llm_provider=os.environ.get("REELFORGE_LLM_PROVIDER", "claude"),
            llm_model=os.environ.get("REELFORGE_LLM_MODEL", "claude-haiku-5-5"),
            anthropic_api_key=os.environ.get("ANTHROPIC_API_KEY"),
            heuristic_weight=_env_float("REELFORGE_HEURISTIC_WEIGHT", 0.4),
            llm_weight=_env_float("REELFORGE_LLM_WEIGHT", 0.6),
        )
        if work_dir is not None:
            cfg.work_dir = work_dir
        return cfg

    @property
    def tier(self) -> str:
        """Model tier → distinct feature set (Flash < Pro < Max)."""
        return {
            "base": "flash", "tiny": "flash", "tiny.en": "flash",
            "small": "pro",
            "medium": "max", "large-v3": "max", "large": "max",
        }.get(self.whisper_model, "flash")

    @property
    def multi_speaker(self) -> bool:
        return self.tier in ("pro", "max")

    @property
    def llm_enabled(self) -> bool:
        """True when the configured provider has a usable key."""
        if self.llm_provider == "claude":
            return bool(self.anthropic_api_key)
        if self.llm_provider == "openai":
            return bool(os.environ.get("OPENAI_API_KEY"))
        if self.llm_provider == "gemini":
            return bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))
        return False
