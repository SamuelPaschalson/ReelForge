"""Pipeline orchestration.

    ingest -> transcribe -> analyze -> select -> (plan -> reframe -> caption
    -> render -> qa) per clip -> manifest

Resumable and idempotent:
  * analysis.json (transcript + VAD + scene cuts) is reused when the source and
    Whisper model match: transcription never runs twice for the same input;
  * LLM scores are cached by a hash of (model, instruction, shortlist), so a
    retried job never pays for the same scoring call twice;
  * every JSON sidecar is written atomically (tmp + rename) and clips render to
    a .part file first, so a crash never leaves a half-written artifact;
  * the manifest is rewritten after every clip (complete=False) so callers can
    show clips as they finish.

`rerender_project` re-runs only plan -> render -> qa for already-selected clips
with new options (aspect, caption style, effects): the non-destructive model
from SPEC Section 6.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from datetime import datetime
from pathlib import Path
from typing import Callable

from .config import Config
from .llm import score_candidates_llm
from .media import extract_audio, extract_poster
from .schemas import Analysis, ClipCandidate, ClipOutput, EffectsPlan, LLMScore, Manifest
from .stages.analyze import analyze
from .stages.caption import build_ass
from .stages.ingest import ingest, is_url
from .stages.plan import build_plan
from .stages.qa import qa_clip
from .stages.reframe import reframe
from .stages.render import render_clip
from .stages.select import apply_llm_scores, generate_candidates, select_clips, shortlist_for_llm
from .stages.transcribe import transcribe
from .styles import get_style
from .text import write_srt

ProgressFn = Callable[[str], None]

_CANDIDATES_KEEP = 400  # candidates.json is for inspection; keep the top N


def _slugify(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value).strip("-").lower()
    return value[:48] or "project"


def _project_name(input_str: str) -> str:
    stem = "clip" if is_url(input_str) else Path(input_str).stem
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    return f"{_slugify(stem)}-{stamp}"


def write_atomic(path: Path, text: str) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def _llm_cache_key(cfg: Config, shortlist: list[ClipCandidate]) -> str:
    h = hashlib.sha256()
    h.update(f"{cfg.llm_model}|{cfg.instruction or ''}|v2".encode())
    for c in shortlist:
        h.update(f"|{c.start:.3f}-{c.end:.3f}".encode())
    return h.hexdigest()[:24]


def _score_with_cache(
    shortlist: list[ClipCandidate], cfg: Config, project_dir: Path, log: ProgressFn
) -> dict:
    cache_path = project_dir / "llm_scores.json"
    key = _llm_cache_key(cfg, shortlist)
    if cache_path.exists():
        try:
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
            if cached.get("key") == key:
                log("[select:llm] reusing cached LLM scores (no new API call)")
                return {
                    cid: (LLMScore.model_validate(v["score"]), v["meta"])
                    for cid, v in cached["scores"].items()
                }
        except (json.JSONDecodeError, KeyError, ValueError):
            pass
    scores = score_candidates_llm(shortlist, cfg, progress=lambda m: log(f"[select:llm] {m}"))
    if scores:
        write_atomic(cache_path, json.dumps({
            "key": key,
            "scores": {cid: {"score": s.model_dump(), "meta": meta} for cid, (s, meta) in scores.items()},
        }, indent=2))
    return scores


def _effects_for(cand: ClipCandidate, cfg: Config) -> EffectsPlan:
    return EffectsPlan(
        hook_title=(cand.suggested_title if cfg.hook_title else None),
        progress_bar=cfg.progress_bar,
        watermark=cfg.watermark,
    )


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

    cfg.validate()
    project = project_name or _project_name(input_str)
    project_dir = (cfg.work_dir / project).resolve()
    project_dir.mkdir(parents=True, exist_ok=True)
    analysis_path = project_dir / "analysis.json"
    audio_path = project_dir / "audio.wav"

    # --- Stage 1: ingest ---
    log(f"[ingest] {input_str if is_url(input_str) else Path(input_str).name}")
    source = ingest(input_str, project_dir, cfg, progress=lambda m: log(f"[ingest] {m}"))
    dims = f"{source.width}x{source.height}" if source.width else "audio-only"
    log(f"[ingest] duration={source.duration:.1f}s {dims} audio={source.has_audio}")

    # --- Stage 2: transcribe (cached per source + model) ---
    analysis: Analysis | None = None
    want_model = f"faster-whisper/{cfg.whisper_model}"
    if resume and analysis_path.exists():
        try:
            cached = Analysis.model_validate_json(analysis_path.read_text(encoding="utf-8"))
            if cached.model == want_model and abs(cached.source.duration - source.duration) < 0.5:
                analysis = cached
                log("[transcribe] cached transcript found, reusing")
            else:
                log("[transcribe] cached transcript is for a different model/source, redoing")
        except ValueError:
            log("[transcribe] cached analysis unreadable, redoing")
    if analysis is None:
        analysis = transcribe(source, project_dir, cfg, progress=lambda m: log(f"[transcribe] {m}"))
        write_atomic(analysis_path, analysis.model_dump_json(indent=2))
    analysis.source = source  # paths may have moved since the cache was written

    srt_path = project_dir / "transcript.srt"
    write_srt(analysis.sentences, srt_path)

    # --- Stage 3: analyze (VAD speech segments + scene cuts), cached ---
    if analysis.analyzed:
        log("[analyze] cached speech segments + scene cuts, reusing")
    else:
        if not audio_path.exists():
            extract_audio(source.path, audio_path)
        speech, cuts = analyze(
            source.path, audio_path, bool(source.width), cfg,
            progress=lambda m: log(f"[analyze] {m}"),
        )
        analysis.speech_segments = speech
        analysis.scene_cuts = cuts
        analysis.analyzed = True
        write_atomic(analysis_path, analysis.model_dump_json(indent=2))

    # --- Stage 4: select (candidates + heuristic + optional LLM) ---
    log("[select] generating candidate windows")
    candidates = generate_candidates(analysis.sentences, analysis.speech_segments, analysis.scene_cuts, cfg)
    llm_used = False
    if cfg.llm_enabled and candidates:
        shortlist = shortlist_for_llm(candidates, cfg.llm_top_k)
        scores_map = _score_with_cache(shortlist, cfg, project_dir, log)
        apply_llm_scores(candidates, scores_map, cfg)
        llm_used = bool(scores_map)
    else:
        log("[select] heuristic-only (no LLM key configured)")
    selected = select_clips(candidates, cfg)
    log(f"[select] {len(candidates)} candidates -> {len(selected)} selected")

    keep = sorted(candidates, key=lambda c: (c.selected, c.scores.final), reverse=True)[:_CANDIDATES_KEEP]
    candidates_path = project_dir / "candidates.json"
    write_atomic(candidates_path, json.dumps([c.model_dump() for c in keep], indent=2))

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
        llm_used=llm_used,
        clips=[],
    )

    # --- Stages 5-9: plan -> reframe -> caption -> render -> qa (per clip) ---
    if render and selected:
        _render_clips(selected, analysis, project_dir, cfg, log, manifest)
    else:
        manifest.clips = [ClipOutput(id=c.id, aspect=cfg.aspect, status="planned") for c in selected]

    manifest.complete = True
    write_atomic(project_dir / "manifest.json", manifest.model_dump_json(indent=2))
    log(f"[done] {sum(1 for c in manifest.clips if c.status == 'ready')} clips ready")
    return manifest


def rerender_project(
    project_dir: Path,
    cfg: Config,
    progress: ProgressFn | None = None,
    clip_ids: list[str] | None = None,
) -> Manifest:
    """Re-render already-selected clips with new render options. No ingest, no
    transcription, no re-selection (so clip identity is stable)."""
    def log(msg: str) -> None:
        if progress:
            progress(msg)

    cfg.validate()
    project_dir = project_dir.resolve()
    analysis = Analysis.model_validate_json((project_dir / "analysis.json").read_text(encoding="utf-8"))
    cands = [ClipCandidate.model_validate(c) for c in
             json.loads((project_dir / "candidates.json").read_text(encoding="utf-8"))]
    selected = sorted((c for c in cands if c.selected), key=lambda c: c.id)
    if clip_ids:
        selected = [c for c in selected if c.id in set(clip_ids)]
    if not selected:
        raise ValueError("No selected clips to re-render in this project.")

    manifest_path = project_dir / "manifest.json"
    manifest = Manifest.model_validate_json(manifest_path.read_text(encoding="utf-8"))
    manifest.complete = False
    log(f"[render] re-rendering {len(selected)} clips as {cfg.aspect} / {cfg.caption_style_id}")
    _render_clips(selected, analysis, project_dir, cfg, log, manifest)
    manifest.complete = True
    write_atomic(manifest_path, manifest.model_dump_json(indent=2))
    log(f"[done] {sum(1 for c in manifest.clips if c.status == 'ready')} clips ready")
    return manifest


def _upsert(manifest: Manifest, out: ClipOutput) -> None:
    for i, existing in enumerate(manifest.clips):
        if existing.id == out.id:
            manifest.clips[i] = out
            return
    manifest.clips.append(out)
    manifest.clips.sort(key=lambda c: c.id)


def _render_clips(
    selected: list[ClipCandidate],
    analysis: Analysis,
    project_dir: Path,
    cfg: Config,
    log: ProgressFn,
    manifest: Manifest,
) -> None:
    clips_dir = project_dir / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)
    style = get_style(cfg.caption_style_id)
    manifest_path = project_dir / "manifest.json"
    log(f"[render] {len(selected)} clips to render")

    for cand in selected:
        out = ClipOutput(id=cand.id, aspect=cfg.aspect, status="rendering",
                         caption_style_id=style.id)
        try:
            plan = build_plan(
                cand, analysis.source.path, aspect=cfg.aspect,
                caption_style_id=style.id, normalize_audio=cfg.normalize_audio,
                words=analysis.words, source_duration=analysis.source.duration,
                lead_pad=cfg.lead_pad_s, tail_pad=cfg.tail_pad_s,
                effects=_effects_for(cand, cfg),
            )
            reframe(analysis.source, plan, mode=cfg.reframe_mode, scene_cuts=analysis.scene_cuts,
                    progress=lambda m, c=cand: log(f"[reframe {c.id}] {m}"))

            ass_path = clips_dir / f"{cand.id}.ass"
            cap = build_ass(analysis.words, plan, style, ass_path)

            mp4_path = clips_dir / f"{cand.id}.mp4"
            render_clip(plan, mp4_path, ass_path=ass_path, has_audio=analysis.source.has_audio,
                        progress=lambda m, c=cand: log(f"[render {c.id}] {m}"))

            srt_path = clips_dir / f"{cand.id}.srt"
            clip_sents = [s for s in analysis.sentences if s.end > plan.in_ and s.start < plan.out]
            write_srt(clip_sents, srt_path, offset=plan.in_, clip_end=plan.out)

            write_atomic(clips_dir / f"{cand.id}.plan.json", plan.model_dump_json(indent=2, by_alias=True))

            report = qa_clip(mp4_path, plan, captions_fit=cap.fits)
            out.path = str(mp4_path)
            out.srt_path = str(srt_path)
            out.title = cand.suggested_title
            out.description = cand.description
            out.hashtags = cand.hashtags
            out.transcript = cand.transcript[:1200]
            out.reason = cand.scores.llm.reason if cand.scores.llm else None
            out.start = plan.in_
            out.end = plan.out
            out.score = cand.scores.final
            out.layout = plan.layout
            out.qa = report
            out.status = "ready" if report.passed else "failed"

            thumb = extract_poster(mp4_path, clips_dir / f"{cand.id}.jpg",
                                   at=min(1.0, plan.duration / 2))
            if thumb is not None:
                out.thumb = str(thumb)

            flag = "OK" if report.passed else f"QA FAIL: {', '.join(report.reasons)}"
            if report.warnings:
                flag += f" (warn: {', '.join(report.warnings)})"
        except Exception as exc:  # noqa: BLE001 - one clip failing must not sink the run
            out.status = "failed"
            out.error = str(exc)[-500:]
            flag = f"ERROR: {exc}"
        # Persist BEFORE announcing: the API re-reads the manifest on this line.
        _upsert(manifest, out)
        write_atomic(manifest_path, manifest.model_dump_json(indent=2))
        log(f"[qa {cand.id}] {flag}")
