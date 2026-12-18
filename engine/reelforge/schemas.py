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
    title: Optional[str] = None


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
    speech_segments: list[SpeechSegment] = Field(default_factory=list)  # Silero VAD
    scene_cuts: list[float] = Field(default_factory=list)               # PySceneDetect
    # True once stage 3 ran (even if it found nothing) so resume never repeats it.
    analyzed: bool = False


# --------------------------------------------------------------------------
# Selection
# --------------------------------------------------------------------------
class HeuristicScore(BaseModel):
    duration_fit: float = 0.0
    sentence_complete: float = 0.0
    speech_density: float = 0.0
    hook: float = 0.0
    boundary: float = 0.0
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
    description: Optional[str] = None
    hashtags: list[str] = Field(default_factory=list)
    selected: bool = False
    filler: bool = False   # extra pick added because the user asked for more clips
    visual: Optional[str] = None   # found from sound and cutting, not speech: why (stages/moments.py)
    part_index: Optional[int] = None   # "split into parts" mode: 1-based part number
    part_total: Optional[int] = None


# --------------------------------------------------------------------------
# Edit plan (non-destructive) + render output
# --------------------------------------------------------------------------
class CropKeyframe(BaseModel):
    """Crop window at clip-local time `t`. Between keyframes the window moves
    linearly; two keyframes ~1 frame apart encode a hard cut."""

    t: float
    x: int
    y: int
    w: int
    h: int


class Panel(BaseModel):
    """One speaker panel of a split layout: a source rect (s*) scaled into a
    destination rect (d*) of the output canvas."""

    sx: int
    sy: int
    sw: int
    sh: int
    dx: int
    dy: int
    dw: int
    dh: int


class Segment(BaseModel):
    """A stretch of a smart-layout clip with its own panels (clip-local seconds)."""

    start: float
    end: float
    layout: str
    panels: list[Panel] = Field(default_factory=list)


class AudioPlan(BaseModel):
    normalize_lufs: Optional[float] = -14.0
    denoise: bool = False


class NowPlaying(BaseModel):
    """A "now playing" card: live audio bars, a title, a progress line and an
    optional subtitle / player buttons (brand kit overlay, Pro)."""

    title: str
    subtitle: Optional[str] = None
    y: float = 0.5                  # card centre, 0 top .. 1 bottom
    controls: bool = False          # previous / pause / next buttons
    color: str = "FFFFFF"           # RRGGBB


class Sticker(BaseModel):
    """An image or animated GIF placed on the video."""

    path: str
    position: str = "br"            # tl tc tr ml c mr bl bc br
    size: float = 0.28              # width as a share of the frame width
    show: str = "always"            # always | start (first 5 s) | end (last 5 s)


class Outro(BaseModel):
    """An end card appended after the clip (image or animated GIF)."""

    path: str
    seconds: float = 2.5
    bg: str = "000000"              # RRGGBB behind the card


class OverlayPlan(BaseModel):
    now_playing: Optional[NowPlaying] = None
    stickers: list[Sticker] = Field(default_factory=list)
    outro: Optional[Outro] = None

    @property
    def outro_s(self) -> float:
        return self.outro.seconds if self.outro else 0.0


class EffectsPlan(BaseModel):
    """Render-time effects. All deterministic; burned in by FFmpeg/libass."""

    hook_title: Optional[str] = None      # big title card over the first seconds
    hook_title_s: float = 2.8
    progress_bar: bool = False            # retention bar along the bottom edge
    progress_color: str = "0xFF2D7A"      # bar / waveform colour (FFmpeg 0xRRGGBB)
    fade_out: bool = True                 # soft video + audio fade at the end (no abrupt cut)
    loop: bool = False                    # Loop Ender: the last moment blends into the first frame
    watermark: Optional[str] = None       # text mark, e.g. "@handle"
    watermark_image: Optional[str] = None # logo image path (RinDrow's or the user's)
    watermark_position: str = "smart"     # smart | tl | tr | bl | br
    watermark_motion: str = "static"      # static | hop (moves corner every N s: hard to crop)
    watermark_every: float = 6.0
    watermark_opacity: float = 0.8
    captions: bool = True                 # burn captions in (off: clean video + .srt)
    sfx: str = "off"                      # off | subtle | punchy (synthesised sound effects)
    sfx_events: list[tuple[float, str]] = Field(default_factory=list)  # filled after captions
    overlays: Optional[OverlayPlan] = None   # brand kit overlays (Pro)
    mirror: bool = False                  # flip the picture left-right (text is drawn after, so it reads normally)
    # "Max edit": hard punch-ins that hold per spoken line, [[start, end, zoom], ...] in clip seconds
    punches: list[list[float]] = Field(default_factory=list)
    grade: Optional[str] = None           # colour look: cinematic | vivid | moody | warm
    texts: list[dict] = Field(default_factory=list)  # text added in the editor: {text, start, end (clip s), pos, style}
    # the user's own reaction video: {path, pos: tl|tr|bl|br|top|bottom, audio: mix|mute, has_audio}
    reaction: Optional[dict] = None
    # stock-footage cutaways, clip seconds: [{t, d, path, query, source, id}] (drawn under captions)
    broll: list[dict] = Field(default_factory=list)
    # background music under the voice: {path, db, title, credit} (looped, faded, ducked)
    music: Optional[dict] = None


class EditPlan(BaseModel):
    """The non-destructive record. Re-rendering reads this; the original is
    never modified. See docs/SPEC.md Sections 4 and 6."""

    source_asset: str
    in_: float = Field(alias="in")
    out: float
    aspect: str = "9:16"
    out_w: int = 1080
    out_h: int = 1920
    # crop  = face-tracked crop window (crop_keyframes)
    # fit   = whole frame letterboxed over a blurred copy of itself
    # audio = audio-only source: branded background + captions (audiogram)
    # split = two or three speakers stacked (panels), during split_ranges;
    #         the tracked crop (crop_keyframes) covers the rest of the clip
    layout: Literal["crop", "fit", "audio", "split", "smart"] = "crop"
    crop_keyframes: list[CropKeyframe] = Field(default_factory=list)
    panels: list[Panel] = Field(default_factory=list)
    split_ranges: list[tuple[float, float]] = Field(default_factory=list)  # clip-local seconds
    # smart = the layout changes per segment (solo stretches show the tracked crop)
    segments: list[Segment] = Field(default_factory=list)
    border: str = "none"   # none | line | gap, between stacked panels
    caption_style_id: str = "bold_center"
    strip_metadata: bool = True   # drop the source's metadata (device, location, dates, tags)
    audio: AudioPlan = Field(default_factory=AudioPlan)
    effects: EffectsPlan = Field(default_factory=EffectsPlan)

    model_config = {"populate_by_name": True}

    @property
    def duration(self) -> float:
        return max(0.0, self.out - self.in_)


class QAReport(BaseModel):
    passed: bool = False
    not_black: Optional[bool] = None
    has_audio: Optional[bool] = None
    audio_level_db: Optional[float] = None
    duration_ok: Optional[bool] = None
    captions_fit: Optional[bool] = None
    playable: Optional[bool] = None
    reasons: list[str] = Field(default_factory=list)    # blocking failures
    warnings: list[str] = Field(default_factory=list)   # shipped, but flagged


class ClipOutput(BaseModel):
    id: str
    path: Optional[str] = None
    srt_path: Optional[str] = None
    thumb: Optional[str] = None
    title: Optional[str] = None
    description: Optional[str] = None
    hashtags: list[str] = Field(default_factory=list)
    transcript: Optional[str] = None
    summary: Optional[str] = None    # what the clip is about (one line)
    reason: Optional[str] = None     # why the model chose it
    start: Optional[float] = None
    end: Optional[float] = None
    score: Optional[float] = None
    aspect: str = "9:16"
    layout: Optional[str] = None
    caption_style_id: Optional[str] = None
    caption_lang: Optional[str] = None
    filler: bool = False
    part_index: Optional[int] = None
    part_total: Optional[int] = None
    status: Literal["planned", "rendering", "qa", "ready", "failed"] = "planned"
    qa: Optional[QAReport] = None
    error: Optional[str] = None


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
    llm_used: bool = False
    n_requested: int = 0
    complete: bool = False   # False while clips are still rendering
    clips: list[ClipOutput] = Field(default_factory=list)
