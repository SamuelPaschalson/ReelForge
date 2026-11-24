"""Typed stage contracts (the authoritative data model for the pipeline).

Every stage reads and writes these models; they serialize to the JSON sidecars
described in docs/SPEC.md (analysis.json, manifest.json, edit plans). Keeping
them in one place means any stage can be tested in isolation and the pipeline
is resumable from disk.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


# --------------------------------------------------------------------------
# Ingest / analysis
# --------------------------------------------------------------------------
class SourceMedia(BaseModel):
    path: str
    duration: float = 0.0
    width: Optional[int] = None
    height: Optional[int] = None
    fps: Optional[float] = None
    has_audio: bool = False
    source_kind: Literal["upload", "url"] = "upload"
    source_url: Optional[str] = None


class Word(BaseModel):
    start: float
    end: float
    text: str


class Sentence(BaseModel):
    start: float
    end: float
    text: str


class SpeechSegment(BaseModel):
    start: float
    end: float


class Analysis(BaseModel):
    """Output of transcribe + analyze. Computed once per source and reused."""

    source: SourceMedia
    language: Optional[str] = None
    model: Optional[str] = None
    words: list[Word] = Field(default_factory=list)
    sentences: list[Sentence] = Field(default_factory=list)
    speech_segments: list[SpeechSegment] = Field(default_factory=list)  # Silero VAD (later)
    scene_cuts: list[float] = Field(default_factory=list)               # PySceneDetect (later)


# --------------------------------------------------------------------------
# Selection
# --------------------------------------------------------------------------
class HeuristicScore(BaseModel):
    duration_fit: float = 0.0
    sentence_complete: float = 0.0
    speech_density: float = 0.0
    hook: float = 0.0
    total: float = 0.0


class LLMScore(BaseModel):
    hook: float = 0.0
    completeness: float = 0.0
    info_value: float = 0.0
    standalone: bool = False
    total: float = 0.0
    reason: str = ""


class ClipScores(BaseModel):
    heuristic: HeuristicScore = Field(default_factory=HeuristicScore)
    llm: Optional[LLMScore] = None
    final: float = 0.0


class ClipCandidate(BaseModel):
    id: str
    start: float
    end: float
    duration: float
    transcript: str = ""
    scores: ClipScores = Field(default_factory=ClipScores)
    suggested_title: Optional[str] = None
    selected: bool = False


# --------------------------------------------------------------------------
# Edit plan (non-destructive) + render output
# --------------------------------------------------------------------------
class CropKeyframe(BaseModel):
    t: float
    x: int
    y: int
    w: int
    h: int


class Panel(BaseModel):
    """One face panel: a source crop rect placed at a destination rect in the
    output. Multiple panels compose a multi-speaker split layout."""

    sx: int
    sy: int
    sw: int
    sh: int
    dx: int
    dy: int
    dw: int
    dh: int


class AudioPlan(BaseModel):
    normalize_lufs: Optional[float] = -14.0
    denoise: bool = False


class EditPlan(BaseModel):
    """The non-destructive record. Re-rendering reads this; the original is
    never modified. See docs/SPEC.md Sections 4 and 6."""

    source_asset: str
    in_: float = Field(alias="in")
    out: float
    aspect: str = "9:16"
    out_w: int = 1080
    out_h: int = 1920
    crop_keyframes: list[CropKeyframe] = Field(default_factory=list)
    panels: list[Panel] = Field(default_factory=list)  # multi-speaker layout
    caption_style_id: str = "bold_center"
    audio: AudioPlan = Field(default_factory=AudioPlan)

    model_config = {"populate_by_name": True}


class QAReport(BaseModel):
    passed: bool = False
    not_black: Optional[bool] = None
    has_audio: Optional[bool] = None
    duration_ok: Optional[bool] = None
    captions_fit: Optional[bool] = None
    playable: Optional[bool] = None
    reasons: list[str] = Field(default_factory=list)


class ClipOutput(BaseModel):
    id: str
    path: Optional[str] = None
    srt_path: Optional[str] = None
    thumb: Optional[str] = None
    title: Optional[str] = None
    start: Optional[float] = None
    end: Optional[float] = None
    score: Optional[float] = None
    aspect: str = "9:16"
    status: Literal["planned", "rendering", "qa", "ready", "failed"] = "planned"
    qa: Optional[QAReport] = None


# --------------------------------------------------------------------------
# Manifest (top-level project result)
# --------------------------------------------------------------------------
class Manifest(BaseModel):
    project: str
    project_dir: str
    source: SourceMedia
    language: Optional[str] = None
    transcript_srt: Optional[str] = None
    analysis_json: Optional[str] = None
    candidates_json: Optional[str] = None
    n_words: int = 0
    n_sentences: int = 0
    n_candidates: int = 0
    n_selected: int = 0
    clips: list[ClipOutput] = Field(default_factory=list)
