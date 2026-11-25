"""Pipeline orchestration.

Current build covers stages 1-4 (ingest -> transcribe -> analyze -> select) and
writes the artifacts later stages consume. It is resumable: cached transcript
and analysis are reused when present.

Later stages (plan, reframe, caption, render, qa) slot in here without changing
the stage contracts.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Callable

from .config import Config
from .media import extract_audio, extract_poster
from .schemas import Analysis, ClipCandidate, ClipOutput, Manifest
from .stages.analyze import analyze
from .stages.caption import build_ass
from .stages.ingest import ingest, is_url
from .stages.plan import build_plan
from .stages.qa import qa_clip
from .stages.reframe import reframe
from .stages.render import render_clip
from .stages.select import apply_llm_scores, generate_candidates, select_clips
from .llm import score_candidates_llm
from .stages.transcribe import transcribe
from .styles import get_style, style_from_config
from .text import write_srt

ProgressFn = Callable[[str], None]


def _slugify(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value).strip("-").lower()
    return value[:48] or "project"


def _project_name(input_str: str) -> str:
    stem = "clip" if is_url(input_str) else Path(input_str).stem
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    return f"{_slugify(stem)}-{stamp}"


def run_pipeline(
    input_str: str,
    cfg: Config,
    progress: ProgressFn | None = None,
    resume: bool = True,
    render: bool = True,
    project_name: str | None = None,
) -> Manifest:
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    project = project_name or _project_name(input_str)
    project_dir = (cfg.work_dir / project).resolve()
    project_dir.mkdir(parents=True, exist_ok=True)
    analysis_path = project_dir / "analysis.json"
    audio_path = project_dir / "audio.wav"

    # --- Stage 1: ingest ---
    log(f"[ingest] {input_str}")
    source = ingest(input_str, project_dir)
    dims = f"{source.width}x{source.height}" if source.width else "audio-only"
    log(f"[ingest] duration={source.duration:.1f}s {dims} audio={source.has_audio}")

    # --- Stage 2: transcribe (cached) ---
    if resume and analysis_path.exists():
        log("[transcribe] analysis.json found — reusing cached transcript")
        analysis = Analysis.model_validate_json(analysis_path.read_text(encoding="utf-8"))
    else:
        analysis = transcribe(source, project_dir, cfg, progress=lambda m: log(f"[transcribe] {m}"))
        analysis_path.write_text(analysis.model_dump_json(indent=2), encoding="utf-8")
        log(f"[transcribe] wrote {analysis_path.name}")

    srt_path = project_dir / "transcript.srt"
    write_srt(analysis.sentences, srt_path)

    # --- Stage 3: analyze (VAD speech segments + scene cuts), cached ---
    if analysis.speech_segments:
        log("[analyze] cached speech segments — reusing")
    else:
        if not audio_path.exists():  # e.g. resumed run where extraction was skipped
            extract_audio(source.path, audio_path)
        has_video = bool(source.width)
        speech, cuts = analyze(
            source.path, audio_path, has_video, cfg,
            progress=lambda m: log(f"[analyze] {m}"),
        )
        analysis.speech_segments = speech
        analysis.scene_cuts = cuts
        analysis_path.write_text(analysis.model_dump_json(indent=2), encoding="utf-8")

    # --- Stage 4: select (candidate generation + heuristic + optional LLM) ---
    candidates = generate_candidates(
        analysis.sentences, analysis.speech_segments, analysis.scene_cuts, cfg
    )
    if cfg.llm_enabled and candidates:
        scores_map = score_candidates_llm(candidates, cfg, progress=lambda m: log(f"[select:llm] {m}"))
        apply_llm_scores(candidates, scores_map, cfg)
    else:
        log("[select] heuristic-only (no LLM key configured)")
    selected = select_clips(candidates, cfg)
    log(f"[select] {len(candidates)} candidates -> {len(selected)} selected")

    candidates_path = project_dir / "candidates.json"
    candidates_path.write_text(
        json.dumps([c.model_dump() for c in candidates], indent=2), encoding="utf-8"
    )

    # --- Stages 5-9: plan -> reframe -> caption -> render -> qa (per clip) ---
    if render and selected:
        clip_outputs = _render_clips(selected, analysis, project_dir, cfg, log)
    else:
        clip_outputs = [ClipOutput(id=c.id, aspect=cfg.aspect, status="planned") for c in selected]

    manifest = Manifest(
        project=project,
        project_dir=str(project_dir),
        source=analysis.source,
        language=analysis.language,
        transcript_srt=str(srt_path),
        analysis_json=str(analysis_path),
        candidates_json=str(candidates_path),
        n_words=len(analysis.words),
        n_sentences=len(analysis.sentences),
        n_candidates=len(candidates),
        n_selected=len(selected),
        clips=clip_outputs,
    )
    (project_dir / "manifest.json").write_text(
        manifest.model_dump_json(indent=2), encoding="utf-8"
    )
    return manifest


def _tighten_to_speech(start, end, speech, pad=0.15):
    """Trim dead air at a clip's edges by snapping to the speech inside it."""
    inside = [s for s in speech if s.end > start and s.start < end]
    if not inside:
        return start, end
    ns = max(start, min(s.start for s in inside) - pad)
    ne = min(end, max(s.end for s in inside) + pad)
    return (ns, ne) if ne - ns > 1.0 else (start, end)


def _render_clips(
    selected: list[ClipCandidate],
    analysis: Analysis,
    project_dir: Path,
    cfg: Config,
    log: ProgressFn,
) -> list[ClipOutput]:
    clips_dir = project_dir / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)
    style = style_from_config(cfg.caption_config) if cfg.caption_config else get_style(cfg.caption_style_id)
    outputs: list[ClipOutput] = []

    for cand in selected:
        out = ClipOutput(id=cand.id, aspect=cfg.aspect, status="rendering")
        try:
            in_s, out_s = cand.start, cand.end
            if cfg.trim_silence:
                in_s, out_s = _tighten_to_speech(cand.start, cand.end, analysis.speech_segments)
            # Max tier also cleans audio automatically and exports at 1080p; the
            # other tiers export 720p (much smaller files, the social default).
            denoise = cfg.denoise or cfg.tier == "max"
            res = "1080" if cfg.tier == "max" else "720"
            plan = build_plan(
                cand, analysis.source.path, aspect=cfg.aspect,
                caption_style_id=cfg.caption_style_id, normalize_audio=cfg.normalize_audio,
                denoise=denoise, res=res, in_override=in_s, out_override=out_s,
            )
            reframe(analysis.source, plan, multi_speaker=cfg.multi_speaker,
                    progress=lambda m, c=cand: log(f"[reframe {c.id}] {m}"))

            ass_path = clips_dir / f"{cand.id}.ass"
            build_ass(analysis.words, plan, style, ass_path)

            mp4_path = clips_dir / f"{cand.id}.mp4"
            render_clip(plan, mp4_path, ass_path=ass_path,
                        progress=lambda m, c=cand: log(f"[render {c.id}] {m}"))

            # Clip-local SRT alongside the MP4 (for editing / manual upload).
            srt_path = clips_dir / f"{cand.id}.srt"
            clip_sents = [s for s in analysis.sentences if s.end > cand.start and s.start < cand.end]
            write_srt(clip_sents, srt_path, offset=cand.start)

            # Persist the non-destructive plan next to the clip.
            (clips_dir / f"{cand.id}.plan.json").write_text(
                plan.model_dump_json(indent=2, by_alias=True), encoding="utf-8"
            )

            report = qa_clip(mp4_path, plan)
            out.path = str(mp4_path)
            out.srt_path = str(srt_path)
            out.title = cand.suggested_title
            out.start = cand.start
            out.end = cand.end
            out.score = cand.scores.final
            out.qa = report
            out.status = "ready" if report.passed else "failed"

            # Poster thumbnail for the web UI (best-effort).
            thumb = extract_poster(mp4_path, clips_dir / f"{cand.id}.jpg", at=min(1.0, (cand.end - cand.start) / 2))
            if thumb is not None:
                out.thumb = str(thumb)

            flag = "OK" if report.passed else f"QA FAIL: {', '.join(report.reasons)}"
            log(f"[qa {cand.id}] {flag}")
        except Exception as exc:  # noqa: BLE001 - one clip failing must not sink the run
            out.status = "failed"
            log(f"[render {cand.id}] ERROR: {exc}")
        outputs.append(out)

    return outputs
