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

Render reuse: each rendered clip stores a key (hash of its plan inputs + render
options). A retry, a "make more clips" run or a re-render with unchanged
settings reuses finished clips instead of encoding them again.
"""

from __future__ import annotations

import dataclasses
import hashlib
import json
import os
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Callable

from .config import Config
from .llm import score_candidates_llm
from .media import extract_audio, extract_poster
from .schemas import Analysis, ClipCandidate, ClipOutput, EffectsPlan, LLMScore, Manifest, QAReport, Sentence
from .stages.analyze import analyze
from .stages.caption import build_ass
from .stages.ingest import ingest, is_url
from .stages.plan import build_plan
from .stages.qa import qa_clip
from .stages.reframe import reframe, resolve_face_model
from .stages.render import render_clip
from .stages.select import (
    apply_llm_scores, filler_candidates, generate_candidates, part_candidates, select_clips,
    shortlist_for_llm,
)
from .stages.transcribe import transcribe
from .stages.watermark import resolve_image
from .styles import get_style, hex_to_ass, style_from_brand, with_overrides
from .text import write_srt

ProgressFn = Callable[[str], None]

_CANDIDATES_KEEP = 400  # candidates.json is for inspection; keep the top N
RENDER_VERSION = "4"    # bump when render output changes for the same inputs
FILLER_REASON = "Extra pick: added because you asked for the full count."

_HOOK_WORDS = ("how ", "why ", "the secret", "most people", "nobody", "the truth",
               "here's", "here is", "stop ", "never ", "imagine", "the reason", "what if")


def _clip_summary(text: str, description: str | None) -> str:
    """What the clip is about, in one line: the AI caption when we have one,
    else the first complete sentence of the transcript, trimmed."""
    if description and description.strip():
        return description.strip()[:200]
    t = (text or "").strip()
    if not t:
        return ""
    first = re.split(r"(?<=[.!?])\s", t, maxsplit=1)[0].strip() or t
    words = first.split()
    if len(words) > 24:
        first = " ".join(words[:24]) + "…"
    return first[:200]


def _why_chosen(text: str, duration: float, scores) -> str:
    """Why the model picked this clip: the strongest signals it actually scored
    on (hook, a complete thought, speech density, length, clean cuts) plus the
    virality score — so the reason reflects the real selection, not boilerplate."""
    h = getattr(scores, "heuristic", None)
    head = (text or "").lower()[:90]
    hook_kw = "?" in (text or "")[:90] or any(w in head for w in _HOOK_WORDS)
    # (signal value, phrase) — ranked so we cite the two that stood out most.
    comps = [
        (max(getattr(h, "hook", 0.0), 0.7 if hook_kw else 0.0), "a strong hook in the opening seconds"),
        (getattr(h, "sentence_complete", 0.0), "a complete thought with a clean start and finish"),
        (getattr(h, "speech_density", 0.0), "packed with talking, almost no dead air"),
        (getattr(h, "duration_fit", 0.0), "an ideal length for Shorts and Reels"),
        (getattr(h, "boundary", 0.0), "clean cut points, so nothing feels chopped"),
    ] if h else []
    phrases = [p for v, p in sorted(comps, key=lambda c: c[0], reverse=True) if v >= 0.5][:2]
    if not phrases:
        if hook_kw:
            phrases.append("a strong hook in the opening seconds")
        if 12 <= (duration or 0) <= 60:
            phrases.append("a tight, self-contained length made for Shorts and Reels")
    if not phrases:
        phrases.append("it stands on its own as a self-contained moment")
    final = int(round((getattr(scores, "final", 0.0) or 0.0) * 100))
    lead = f"Scored {final}/100 for virality. " if final else "Could go viral. "
    return lead + "Chosen for " + "; ".join(phrases[:2]) + "."


def _slugify(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value).strip("-").lower()
    return value[:48] or "project"


def _project_name(input_str: str) -> str:
    stem = "clip" if is_url(input_str) else Path(input_str).stem
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    return f"{_slugify(stem)}-{stamp}"


def write_atomic(path: Path, text: str) -> None:
    """Write via a temp file + rename so readers never see half a file.

    On Windows the rename fails with WinError 5/32 while another process (the
    API polling manifest.json, antivirus, the indexer) has the target open, so
    retry with backoff before giving up. A unique temp name keeps concurrent
    writers from clobbering each other's temp file.
    """
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{time.monotonic_ns()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    delay = 0.02
    try:
        for attempt in range(12):  # ~5s worst case
            try:
                os.replace(tmp, path)
                return
            except PermissionError:
                if attempt == 11:
                    raise
                time.sleep(delay)
                delay = min(delay * 2, 0.8)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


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


def _progress_color(cfg: Config) -> str:
    ass = hex_to_ass((cfg.brand_kit or {}).get("progressColor"), "")
    # &H00BBGGRR -> 0xRRGGBB for FFmpeg
    return f"0x{ass[8:10]}{ass[6:8]}{ass[4:6]}" if ass else "0xFF2D7A"


def _effects_for(cand: ClipCandidate, cfg: Config, title: str | None = None) -> EffectsPlan:
    title = title if title is not None else cand.suggested_title
    if cand.part_index:
        # Parts: the "Part N of M" card if asked for, else the part's own hook (when the AI wrote one).
        plain = bool(re.fullmatch(r"Part \d+ of \d+", (title or "").strip()))
        if cfg.part_label:
            title = f"Part {cand.part_index} of {cand.part_total}" if cand.part_total else title
        show = cfg.part_label or (cfg.hook_title and not plain)
    else:
        show = cfg.hook_title
    return EffectsPlan(
        hook_title=(title if show else None),
        # a "none" progress colour in the brand kit means no bar
        progress_bar=cfg.progress_bar and str((cfg.brand_kit or {}).get("progressColor", "")).lower() != "none",
        progress_color=_progress_color(cfg),
        fade_out=cfg.fade_out and not cfg.loop_end,   # a loop replaces the fade to black
        loop=cfg.loop_end,
        watermark=cfg.watermark,
        watermark_image=resolve_image(cfg.watermark_image),
        watermark_position=cfg.watermark_position,
        watermark_motion=cfg.watermark_motion,
        watermark_every=cfg.watermark_every,
        watermark_opacity=cfg.watermark_opacity,
        captions=cfg.burn_captions,
        sfx=cfg.sfx,
        mirror=cfg.mirror,
        overlays=_overlays_for(cand, cfg, title),
    )


def _overlays_for(cand: ClipCandidate, cfg: Config, title: str | None):
    """Brand kit overlays for one clip (None when the kit has none)."""
    from pathlib import Path as _P

    from .schemas import NowPlaying, Outro, OverlayPlan, Sticker

    o = cfg.overlays or {}
    if not isinstance(o, dict) or not o:
        return None
    hexok = lambda v, d: v.lstrip("#").upper() if isinstance(v, str) and len(v.lstrip("#")) == 6 else d  # noqa: E731
    npc = None
    n = o.get("nowPlaying") or {}
    if n.get("on"):
        words = (cand.transcript or "").split()
        auto = title or cand.suggested_title or " ".join(words[:6])
        npc = NowPlaying(
            title=(str(n.get("title") or "").strip() or auto or "Now playing")[:60],
            subtitle=(str(n.get("subtitle") or "").strip()[:60] or None),
            y={"upper": 0.3, "center": 0.5, "lower": 0.66}.get(n.get("position"), 0.5),
            controls=bool(n.get("controls")),
            color=hexok(n.get("color"), "FFFFFF"),
        )
    stickers = [
        Sticker(path=s["path"], position=s.get("position", "br"),
                size={"s": 0.18, "m": 0.28, "l": 0.4}.get(s.get("size"), 0.28), show=s.get("show", "always"))
        for s in (o.get("stickers") or [])[:3]
        if isinstance(s, dict) and s.get("path") and _P(s["path"]).exists()
    ]
    out = o.get("outro") or {}
    outro = (Outro(path=out["path"], seconds=max(1.0, min(5.0, float(out.get("seconds") or 2.5))),
                   bg=hexok(out.get("bg"), "000000"))
             if out.get("path") and _P(out["path"]).exists() else None)
    if not (npc or stickers or outro):
        return None
    return OverlayPlan(now_playing=npc, stickers=stickers, outro=outro)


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
    from .stages.transcribe import model_tag

    want_model = model_tag(cfg)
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
    if cfg.recap_dub and analysis.source.source_url and not source.source_url:
        # a language version runs on the original's file: keep its link and title for the credit
        source.source_url, source.title = analysis.source.source_url, analysis.source.title
    analysis.source = source  # paths may have moved since the cache was written
    from .stages.transcribe import tidy_words

    analysis.words = tidy_words(analysis.words)  # also fixes transcripts cached before this existed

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

    # --- Movie recap: one narrated video instead of clips ---
    if cfg.mode == "recap":
        return _recap(input_str, project, project_dir, analysis, analysis_path, srt_path, cfg, log)

    # --- Stage 4: select (candidates + heuristic + optional LLM) ---
    llm_used = False
    if cfg.mode == "parts":
        candidates = part_candidates(analysis.source.duration, cfg.part_len_s, analysis.words,
                                     analysis.scene_cuts, cfg.part_max_s)
        n = len(candidates)
        each = analysis.source.duration / max(1, n)
        log(f"[select] splitting into {n} part{'s' if n != 1 else ''} of about {int(each // 60)}:{int(each % 60):02d}")
        log(f"[select] {n} candidates -> {n} selected")
        if n > 1:
            from .stages.parthooks import write as write_part_hooks
            if write_part_hooks(candidates, getattr(analysis.source, "title", None) or "", project_dir, cfg, log):
                log("[select] each part opens on its own hook")
        return _finish(input_str, project, project_dir, analysis, analysis_path, srt_path, candidates,
                       candidates, False, cfg, log, render, resume)
    log("[select] generating candidate windows")
    candidates = generate_candidates(analysis.sentences, analysis.speech_segments, analysis.scene_cuts, cfg)
    if cfg.llm_enabled and candidates:
        shortlist = shortlist_for_llm(candidates, cfg.llm_top_k)
        scores_map = _score_with_cache(shortlist, cfg, project_dir, log)
        apply_llm_scores(candidates, scores_map, cfg)
        llm_used = bool(scores_map)
    else:
        log("[select] heuristic-only (no LLM key configured)")
    selected = select_clips(candidates, cfg)
    candidates, selected = _add_visual_moments(analysis, project_dir, candidates, selected, cfg, log)
    if len(selected) < cfg.target_clips and cfg.min_clip_s > 8 and cfg.length_auto:
        # Sparse speech (trailers, music videos): allow shorter clips to reach the count.
        from dataclasses import replace as _replace
        relaxed = _replace(cfg, min_clip_s=max(6.0, cfg.min_clip_s / 2))
        extra = [c for c in generate_candidates(analysis.sentences, analysis.speech_segments, analysis.scene_cuts, relaxed)
                 if c.duration < cfg.min_clip_s]
        for c in candidates:
            c.selected = False
        pool = candidates + extra
        retry = select_clips(pool, relaxed)
        if len(retry) > len(selected):
            log(f"[select] only {len(selected)} full-length moments; allowing shorter clips -> {len(retry)}")
            candidates, selected = pool, retry
        else:
            selected = select_clips(candidates, cfg)
    if len(selected) < cfg.target_clips and cfg.fill:
        extra = filler_candidates(analysis.words, analysis.speech_segments, analysis.scene_cuts,
                                  analysis.source.duration, selected, cfg.target_clips - len(selected), cfg)
        if extra:
            log(f"[select] adding {len(extra)} extra pick(s) to reach the {cfg.target_clips} you asked for")
            candidates = candidates + extra
            selected = selected + extra
    if len(selected) < cfg.target_clips:
        log(f"[select] this video has {len(selected)} standalone moments (asked for {cfg.target_clips})")
    if not analysis.words:
        log("[select] no speech in this video: no captions or cutaways to add")
        fallback = clean_post_title(analysis.source.title or "")
        for c in selected:   # nothing was said to name it after: use the post's own title
            if not c.suggested_title and fallback:
                c.suggested_title = fallback
    log(f"[select] {len(candidates)} candidates -> {len(selected)} selected")
    return _finish(input_str, project, project_dir, analysis, analysis_path, srt_path, candidates,
                   selected, llm_used, cfg, log, render, resume)


def clean_post_title(title: str) -> str:
    """'194M views · 3.2M reactions | DANCING BONINAY #cutebaby #babydance' -> 'DANCING BONINAY'."""
    import re
    parts = [x.strip() for x in re.split(r"\s+[|·•]\s+", title or "") if x.strip()]
    parts = [x for x in parts if not re.fullmatch(r"[\d.,]+[KMB]?\s+(views|reactions|likes|comments|shares|plays)", x, re.I)]
    text = re.sub(r"#\w+", "", " ".join(parts)).strip(" -|·")
    text = re.sub(r"\s{2,}", " ", text)
    return text[:80]


def _add_visual_moments(analysis, project_dir, candidates, selected, cfg, log):
    """Videos with little talking (sports, action, vlogs, music): moments found from sound
    surges and fast cutting compete for every slot. Talking videos only use them to fill
    slots the speech couldn't (before any fixed-length extra picks)."""
    from .stages.moments import LOW_SPEECH_SHARE, speech_share, visual_candidates
    audio = project_dir / "audio.wav"
    if not audio.exists() or cfg.target_clips <= 0:
        return candidates, selected
    share = speech_share(analysis.speech_segments, analysis.source.duration)
    low = share < LOW_SPEECH_SHARE
    if not low and len(selected) >= cfg.target_clips:
        return candidates, selected
    nums = [int(c.id.split("_")[-1]) for c in candidates if c.id.split("_")[-1].isdigit()]
    try:
        vis = visual_candidates(audio, analysis.source.duration, list(analysis.scene_cuts or []), analysis.words,
                                [] if low else selected, cfg.target_clips if low else cfg.target_clips - len(selected),
                                cfg, max(nums, default=0) + 1)
    except Exception as exc:  # noqa: BLE001 - speech clips still work without these
        log(f"[select] visual moments skipped ({str(exc)[:100]})")
        return candidates, selected
    if not vis:
        return candidates, selected
    if low:
        # best of both, no overlaps, by score
        pool = sorted(selected + vis, key=lambda c: c.scores.final, reverse=True)
        keep: list = []
        for c in pool:
            if len(keep) < cfg.target_clips and not any(c.start < k.end + 1.0 and k.start < c.end + 1.0 for k in keep):
                keep.append(c)
        for c in candidates + vis:
            c.selected = c in keep
        n_vis = sum(1 for c in keep if c.visual)
        log(f"[select] little talking ({share:.0%} speech): {n_vis} moment(s) found from sound and cutting")
        return candidates + vis, sorted(keep, key=lambda c: c.start)
    log(f"[select] {len(vis)} more moment(s) found from sound and cutting")
    return candidates + vis, selected + vis


def _recap(input_str, project, project_dir, analysis, analysis_path, srt_path, cfg, log) -> Manifest:
    """Script (AI, text only) -> local voice -> excerpts -> mix. The recap becomes clip_01,
    so the project page previews and downloads it like any clip."""
    from . import recap
    from .voiceover import DEFAULT_VOICE, voice_label, voice_ok

    def as_stage(token):
        return lambda m: log(m.replace("[recap]", f"[{token}]", 1) if m.startswith("[recap]") else f"[{token}] {m}")

    from .voiceover import LANGUAGES, voice_for

    if not voice_ok(cfg.recap_voice):
        if cfg.recap_voice.startswith("el:"):
            log("[select] no ElevenLabs key saved: using the free RinDrow narrator")
        cfg.recap_voice = DEFAULT_VOICE
    cfg.recap_voice = voice_for(cfg.recap_language, cfg.recap_voice)
    if cfg.recap_dub:
        # A language version: the same recap, translated and re-voiced (no new script).
        log(f"[select] translating the recap into {cfg.recap_language}")
        script = recap.translate_script(project_dir, cfg, cfg.recap_language, log=as_stage("select"))
        cfg = dataclasses.replace(cfg, language=LANGUAGES[cfg.recap_language][0])  # captions listen in that language
    else:
        log(f"[select] writing your {cfg.recap_style} recap script")
        script = recap.write_script(project_dir, cfg, cfg.recap_style, cfg.recap_minutes, cfg.recap_language,
                                    cfg.recap_notes or "", cfg.recap_spoilers, log=as_stage("select"),
                                    strength=cfg.recap_strength)
    log(f"[select] script ready: {len(script['lines'])} lines")
    write_atomic(project_dir / "candidates.json", "[]")
    recap.assemble(project_dir, voice=cfg.recap_voice, log=as_stage("render"))
    recap.build_recap_analysis(project_dir, cfg, log=as_stage("render"))
    lines = json.loads((project_dir / "recap" / "lines.json").read_text(encoding="utf-8"))
    src = analysis.source
    credit = f"Source: {src.title or 'the original film'}" + (f" ({src.source_url})" if src.source_url else "")
    narration = " ".join(x["text"] for x in lines if not x.get("film"))
    recap_meta = {
        "title": script.get("title") or (f"{src.title} recap" if src.title else "Movie recap"),
        "description": f"A narrated recap with commentary. {credit}. All rights to the original belong to their owners.",
        "transcript": narration[:1200],
        "summary": next((x["text"] for x in lines if not x.get("film")), None),
        "reason": f"Movie recap: {cfg.recap_style}, about {cfg.recap_minutes:g} minutes, voice {voice_label(cfg.recap_voice)}.",
    }
    write_atomic(project_dir / "recap" / "meta.json", json.dumps(recap_meta, ensure_ascii=False))
    manifest = Manifest(
        project=project, project_dir=str(project_dir), source=analysis.source, language=analysis.language,
        transcript_srt=str(srt_path), analysis_json=str(analysis_path),
        candidates_json=str(project_dir / "candidates.json"),
        n_words=len(analysis.words), n_sentences=len(analysis.sentences), n_candidates=0, n_selected=1,
        llm_used=True, n_requested=1, clips=[], complete=False,
    )
    _render_recap(project_dir, cfg, log, manifest)
    manifest.complete = True
    write_atomic(project_dir / "manifest.json", manifest.model_dump_json(indent=2))
    log(f"[done] {sum(1 for c in manifest.clips if c.status == 'ready')} clips ready")
    return manifest


def _film_title(project_dir: Path) -> str | None:
    """Title of the film a recap reviews (from the original analysis)."""
    try:
        data = json.loads((Path(project_dir) / "analysis.json").read_text(encoding="utf-8"))
        return ((data.get("source") or {}).get("title") or "").strip() or None
    except (OSError, ValueError):
        return None


def _render_recap(project_dir: Path, cfg: Config, log, manifest: Manifest, previous=None, explicit=None,
                  folder: str = "recap") -> None:
    """The finished recap through the normal clip renderer: any format with smart framing,
    burned-in word captions, watermark, mirror, title card, progress bar, loop ending.
    The narration is designed, so nothing is trimmed, tightened or re-captioned by AI."""
    out_dir = project_dir / folder
    ana = Analysis.model_validate_json((out_dir / "analysis.json").read_text(encoding="utf-8"))
    cand = ClipCandidate.model_validate_json((out_dir / "candidate.json").read_text(encoding="utf-8"))
    rcfg = dataclasses.replace(cfg, mode="story" if folder == "story" else "recap", trim_silence=False, smart_cuts=False, pace=False, cold_open=False,
                               ai_captions=False, fill=False, lead_pad_s=0.0, tail_pad_s=0.0)
    _render_clips([cand], ana, project_dir, rcfg, log, manifest, previous, explicit=explicit)
    meta_p = out_dir / "meta.json"
    meta = json.loads(meta_p.read_text(encoding="utf-8")) if meta_p.exists() else {}
    for i, c in enumerate(manifest.clips):
        if c.id == cand.id and c.status == "ready":
            manifest.clips[i] = c.model_copy(update={k: v for k, v in meta.items() if v}, )



def _finish(input_str, project, project_dir, analysis, analysis_path, srt_path, candidates,
            selected, llm_used, cfg, log, render, resume) -> Manifest:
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
        n_requested=len(selected) if cfg.mode == "parts" else cfg.target_clips,
        clips=[],
    )

    previous: dict[str, ClipOutput] = {}
    old_manifest = project_dir / "manifest.json"
    if resume and old_manifest.exists():
        try:
            previous = {c.id: c for c in Manifest.model_validate_json(
                old_manifest.read_text(encoding="utf-8")).clips}
        except ValueError:
            previous = {}

    ids = {c.id for c in selected}
    manifest.clips = sorted((c for c in previous.values() if c.id in ids and c.status == "ready"), key=lambda c: c.id)

    # --- Stages 5-9: plan -> reframe -> caption -> render -> qa (per clip) ---
    if render and selected:
        _render_clips(selected, analysis, project_dir, cfg, log, manifest, previous, reuse_finished=resume)
        ready = sum(1 for c in manifest.clips if c.status == "ready")
        if cfg.fill and ready < cfg.target_clips:
            extra = filler_candidates(analysis.words, analysis.speech_segments, analysis.scene_cuts,
                                      analysis.source.duration, selected, cfg.target_clips - ready, cfg)
            if extra:
                log(f"[select] adding {len(extra)} extra pick(s) to replace clips that didn't pass quality checks")
                for c in selected:  # failed clips stay listed as failed, not selected
                    if any(o.id == c.id and o.status == "failed" for o in manifest.clips):
                        c.selected = False
                manifest.clips = [o for o in manifest.clips if o.status != "failed"]
                _render_clips(extra, analysis, project_dir, cfg, log, manifest, previous, reuse_finished=resume)
                candidates = candidates + extra
                selected = [c for c in selected if c.selected] + extra
                manifest.n_selected = len(selected)
                keep = sorted(candidates, key=lambda c: (c.selected, c.scores.final), reverse=True)[:_CANDIDATES_KEEP]
                write_atomic(project_dir / "candidates.json", json.dumps([c.model_dump() for c in keep], indent=2))
    else:
        manifest.clips = [ClipOutput(id=c.id, aspect=cfg.aspect, status="planned") for c in selected]

    manifest.complete = True
    write_atomic(project_dir / "manifest.json", manifest.model_dump_json(indent=2))
    log(f"[done] {sum(1 for c in manifest.clips if c.status == 'ready')} clips ready")
    return manifest


def run_story(project_dir: Path, cfg: Config, request: dict, progress: ProgressFn | None = None) -> Manifest:
    """A story video from a topic or a script (story.py), then the normal renderer."""
    from . import story
    from .stages.plan import aspect_dims
    from .voiceover import DEFAULT_VOICE, voice_ok

    def log(msg: str) -> None:
        if progress:
            progress(msg)

    project_dir = Path(project_dir).resolve()
    project_dir.mkdir(parents=True, exist_ok=True)
    cfg = dataclasses.replace(cfg, mode="story")
    log("[ingest] no source video: making one from your story")
    log("[transcribe] nothing to transcribe")
    log("[analyze] nothing to analyze")
    script = story.write_script(project_dir, cfg, request.get("topic") or "", request.get("script") or "",
                                float(request.get("minutes") or 1), request.get("style") or "explainer",
                                request.get("language") or "English", log=log)
    log(f"[select] script ready: {len(script['scenes'])} scenes")
    voice = request.get("voice") or DEFAULT_VOICE
    if not voice_ok(voice):
        if str(voice).startswith("el:"):
            log("[render] no ElevenLabs key saved: using the free RinDrow narrator")
        voice = DEFAULT_VOICE
    w, h = aspect_dims(cfg.aspect if cfg.aspect != "original" else "9:16")
    story.assemble(project_dir, cfg, voice, w, h, log=log, media=request.get("media") or [],
                   script_text=request.get("script") or "")
    story.build_analysis(project_dir, cfg, log=log)
    ana = Analysis.model_validate_json((project_dir / "story" / "analysis.json").read_text(encoding="utf-8"))
    write_atomic(project_dir / "candidates.json", "[]")
    srt_path = project_dir / "transcript.srt"
    write_srt(ana.sentences, srt_path)
    manifest = Manifest(
        project=project_dir.name, project_dir=str(project_dir), source=ana.source, language=ana.language,
        transcript_srt=str(srt_path), analysis_json=str(project_dir / "analysis.json"),
        candidates_json=str(project_dir / "candidates.json"),
        n_words=len(ana.words), n_sentences=len(ana.sentences), n_candidates=0, n_selected=1,
        llm_used=cfg.llm_enabled, n_requested=1, clips=[], complete=False,
    )
    _render_recap(project_dir, cfg, log, manifest, folder="story")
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
    if (project_dir / "story" / "candidate.json").exists():
        manifest_path = project_dir / "manifest.json"
        manifest = Manifest.model_validate_json(manifest_path.read_text(encoding="utf-8"))
        manifest.complete = False
        log(f"[render] re-rendering the story as {cfg.aspect} / {cfg.caption_style_id}")
        _render_recap(project_dir, cfg, log, manifest, {c.id: c for c in manifest.clips}, explicit={"clip_01"}, folder="story")
        manifest.complete = True
        write_atomic(manifest_path, manifest.model_dump_json(indent=2))
        log(f"[done] {sum(1 for c in manifest.clips if c.status == 'ready')} clips ready")
        return manifest
    if (project_dir / "recap" / "candidate.json").exists():
        manifest_path = project_dir / "manifest.json"
        manifest = Manifest.model_validate_json(manifest_path.read_text(encoding="utf-8"))
        manifest.complete = False
        log(f"[render] re-rendering the recap as {cfg.aspect} / {cfg.caption_style_id}")
        _render_recap(project_dir, cfg, log, manifest, {c.id: c for c in manifest.clips}, explicit={"clip_01"})
        manifest.complete = True
        write_atomic(manifest_path, manifest.model_dump_json(indent=2))
        log(f"[done] {sum(1 for c in manifest.clips if c.status == 'ready')} clips ready")
        return manifest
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
    previous = {c.id: c for c in manifest.clips}
    log(f"[render] re-rendering {len(selected)} clips as {cfg.aspect} / {cfg.caption_style_id}")
    _render_clips(selected, analysis, project_dir, cfg, log, manifest, previous, explicit=set(clip_ids or []))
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


def load_edits(clips_dir: Path, clip_id: str) -> dict:
    """User edits for one clip: {"start": s, "end": s, "words": {"<ms>": "text"}}.
    Word keys are the word's start time in the source, in milliseconds."""
    try:
        data = json.loads((clips_dir / f"{clip_id}.edits.json").read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _caption_audio(project_dir: Path, analysis) -> Path | None:
    """Audio for the listening caption check: the extracted track, else the source."""
    wav = Path(project_dir) / "audio.wav"
    if wav.exists():
        return wav
    src = getattr(getattr(analysis, "source", None), "path", None)
    return Path(src) if src and Path(src).exists() else None


def apply_word_edits(words: list, overrides: dict) -> list:
    """Replace edited words; an empty replacement removes the word."""
    if not overrides:
        return words
    from .schemas import Word

    from bisect import bisect_left

    # Keys are the word's start in ms from the editor; timings may have been
    # tidied by a few ms since, so match the nearest key within 80 ms.
    keys = sorted(int(k) for k in overrides if str(k).isdigit())
    out = []
    for w in words:
        ms = w.start * 1000
        i = bisect_left(keys, ms)
        near = [k for k in keys[max(0, i - 1): i + 1] if abs(k - ms) <= 80]
        key = str(min(near, key=lambda k: abs(k - ms))) if near else None
        if key is not None:
            text = str(overrides[key]).strip()
            if not text:
                continue
            out.append(Word(start=w.start, end=w.end, text=text))
        else:
            out.append(w)
    return out


def _settings_key(cand, cfg: Config, style, lang: str | None, edits: dict | None = None) -> str:
    """What the user chose for a clip (window, format, look, layout, edits), without
    engine internals, so engine upgrades don't make finished clips look outdated."""
    data = {
        "window": [round(cand.start, 2), round(cand.end, 2)],
        "aspect": cfg.aspect, "reframe": cfg.reframe_mode,
        "layout": [cfg.layout_lock, cfg.borders, cfg.layout_strict],
        "style": dataclasses.asdict(style) if dataclasses.is_dataclass(style) else repr(style),
        "lang": lang, "edits": edits or {}, "mirror": cfg.mirror,
        "max_edit": cfg.max_edit, "grade": cfg.grade, "smart_cuts": cfg.smart_cuts, "cold_open": cfg.cold_open,
        "pace": cfg.pace, "broll": cfg.broll, "music": cfg.music,
    }
    return hashlib.sha256(json.dumps(data, sort_keys=True, default=str).encode()).hexdigest()[:24]


def _render_key(plan, cfg: Config, style, lang: str | None, edits: dict | None = None) -> str:
    data = {
        "plan": plan.model_dump(mode="json", by_alias=True,
                                exclude={"crop_keyframes", "panels", "split_ranges", "layout"}),
        "reframe": cfg.reframe_mode,
        "layout": [cfg.layout_lock, cfg.borders, cfg.layout_strict],
        "style": dataclasses.asdict(style) if dataclasses.is_dataclass(style) else repr(style),
        "lang": lang,
        "edits": edits or {},
        "broll": cfg.broll,
        "music": cfg.music,
        "v": RENDER_VERSION,
    }
    return hashlib.sha256(json.dumps(data, sort_keys=True, default=str).encode()).hexdigest()[:24]


def _translation_for(
    selected: list[ClipCandidate], analysis: Analysis, project_dir: Path, cfg: Config, log: ProgressFn
) -> tuple[str | None, dict[str, str]]:
    """Burned-in caption language (None = original) and its line translations."""
    lang = (cfg.caption_lang or "").strip() or None
    if not lang or lang == (analysis.language or ""):
        return None, {}
    from .translate import clip_sentences, translate_texts

    texts: list[str] = []
    for c in selected:  # a little slack either side covers the padded plan bounds
        texts += [s.text for s in clip_sentences(analysis, c.start - 2.0, c.end + 2.0)]
        if c.suggested_title:
            texts.append(c.suggested_title)
    mapping = translate_texts(texts, lang, cfg, project_dir / "translations" / f"{lang}.json",
                              progress=lambda m: log(f"[translate] {m}"))
    return lang, mapping


def _render_clean_copy(plan, mp4_path: Path, has_audio: bool, log: ProgressFn, clip_id: str) -> None:
    """A recap without captions, key-point cards, title card, bar or logo, saved beside it as
    <clip>.clean.mp4. "Make Shorts" cuts that one, so the Shorts don't carry the wide recap's
    captions (cropped at the sides) under their own."""
    clean = plan.model_copy(deep=True)
    fx = clean.effects
    fx.texts = []
    fx.hook_title = None
    fx.progress_bar = False
    fx.watermark_image = None
    fx.overlays = None
    fx.loop = False
    out = mp4_path.with_name(f"{clip_id}.clean.mp4")
    log(f"[render {clip_id}] making a copy without captions for Shorts")
    try:
        render_clip(clean, out, ass_path=None, has_audio=has_audio,
                    progress=lambda m: log(f"[render {clip_id}] clean copy: {m}"))
    except Exception as e:  # noqa: BLE001 - the recap itself is done; Shorts fall back to it
        out.unlink(missing_ok=True)
        log(f"[render {clip_id}] couldn't make the copy for Shorts: {e}")


def _music_for(cand, cfg: Config, story_style: str | None, log: ProgressFn) -> dict | None:
    """The clip's background music ({path, db, title, credit}) or None. Never stops a render."""
    if not cfg.music or cfg.music == "off":
        return None
    from . import music
    try:
        hit = music.pick(cfg.music, story_style, cand.id, Path(cfg.work_dir) / "_music")
    except Exception as exc:  # noqa: BLE001
        log(f"[music] skipped ({str(exc)[:120]})")
        return None
    if not hit:
        return None
    db = music.LEVEL_DB["story" if cfg.mode in ("story", "recap") else "clips"]
    log(f"[music {cand.id}] {hit.get('title') or hit['mood']}")
    return {**hit, "db": db}


def _broll_on(cfg: Config) -> bool:
    return cfg.broll in ("light", "more") and cfg.mode not in ("recap", "story")


def _broll_queries(selected, analysis: Analysis, project_dir: Path, cfg: Config, log: ProgressFn) -> dict[str, str]:
    """Stock-footage searches for every clip's lines: one AI request per project (cached)."""
    from .stages import broll
    if not _broll_on(cfg):
        return {}
    if not broll.available():
        log("[broll] no stock footage key set up (Admin > B-roll stock footage); clips are made without B-roll")
        return {}
    lines = [s.text.strip() for c in selected for s in analysis.sentences if s.end > c.start and s.start < c.end]
    return broll.ai_queries(lines, cfg, project_dir / "broll_queries.json", log=lambda m: log(f"[broll] {m}"))


def _broll_for(cand, plan, ana: Analysis, edits: dict, queries: dict, cfg: Config, clips_dir: Path, log: ProgressFn) -> list[dict]:
    """This clip's cutaways (the editor's choice wins), also saved as clips/<id>.broll.json."""
    from .stages import broll
    side = clips_dir / f"{cand.id}.broll.json"
    over = edits.get("broll") if isinstance(edits.get("broll"), list) else None
    if not _broll_on(cfg) or not broll.available():
        side.unlink(missing_ok=True)
        return []
    sents = [(s.start - plan.in_, s.end - plan.in_, s.text) for s in ana.sentences
             if s.start >= plan.in_ - 0.05 and s.end <= plan.out + 0.05]
    hook_s = plan.effects.hook_title_s if plan.effects.hook_title else 0.0
    try:
        items = broll.plan_for_clip(sents, plan.duration, hook_s, cfg.broll, queries, plan.out_w, plan.out_h,
                                    Path(cfg.work_dir) / "_broll", overrides=over,
                                    log=lambda m, c=cand: log(f"[broll {c.id}] {m}"))
    except Exception as exc:  # noqa: BLE001 - a clip without B-roll beats a failed clip
        log(f"[broll {cand.id}] skipped ({str(exc)[:120]})")
        items = []
    if items:
        log(f"[broll {cand.id}] {len(items)} cutaway(s): {', '.join(b['query'] for b in items)}")
    write_atomic(side, json.dumps([{k: b[k] for k in ("t", "d", "query", "source", "id")} for b in items]))
    return items


def _render_clips(
    selected: list[ClipCandidate],
    analysis: Analysis,
    project_dir: Path,
    cfg: Config,
    log: ProgressFn,
    manifest: Manifest,
    previous: dict[str, ClipOutput] | None = None,
    reuse_finished: bool = False,
    explicit: set[str] | None = None,
) -> None:
    """reuse_finished: a resumed run (Try again) keeps clips already rendered with
    the same settings and edits, even if the engine improved since. An explicit
    re-render passes False so every clip gets the latest engine."""
    from .translate import NO_SPACE, clip_sentences, synth_words, translated_sentences

    clips_dir = project_dir / "clips"
    clips_dir.mkdir(parents=True, exist_ok=True)
    style = style_from_brand(cfg.brand_kit, cfg.caption_style_id) if cfg.brand_kit else get_style(cfg.caption_style_id)
    style = with_overrides(style, cfg.caption_y, cfg.caption_animation, cfg.caption_scale)
    manifest_path = project_dir / "manifest.json"
    previous = previous or {}
    lang, mapping = _translation_for(selected, analysis, project_dir, cfg, log)
    log(f"[render] {len(selected)} clips to render")
    broll_queries = _broll_queries(selected, analysis, project_dir, cfg, log)
    music_style = None
    if (project_dir / "story" / "script.json").exists():
        try:
            music_style = json.loads((project_dir / "story" / "script.json").read_text(encoding="utf-8")).get("style")
        except (OSError, ValueError):
            pass

    for cand in selected:
        out = ClipOutput(id=cand.id, aspect=cfg.aspect, status="rendering",
                         caption_style_id=style.id, caption_lang=lang, filler=cand.filler,
                         part_index=cand.part_index, part_total=cand.part_total)
        try:
            edits = load_edits(clips_dir, cand.id)
            user_trim = isinstance(edits.get("start"), (int, float)) and isinstance(edits.get("end"), (int, float)) \
                and 0 <= edits["start"] < edits["end"] <= (analysis.source.duration or 1e9)
            if user_trim:
                cand = cand.model_copy(update={"start": float(edits["start"]), "end": float(edits["end"]),
                                               "duration": float(edits["end"]) - float(edits["start"])})
            # Resume: a clip already finished with the same settings and edits is kept
            # as is (no re-render, no AI calls), so Try again continues where it stopped.
            skey = _settings_key(cand, cfg, style, lang, edits)
            skey_path = clips_dir / f"{cand.id}.skey"
            prev_done = previous.get(cand.id) if previous else None
            done_mp4 = clips_dir / f"{cand.id}.mp4"
            if reuse_finished and prev_done and prev_done.status == "ready" and done_mp4.exists():
                saved = skey_path.read_text(encoding="utf-8").strip() if skey_path.exists() else None
                if saved is None or saved == skey:  # clips from before this check: same project settings
                    if saved is None:
                        skey_path.write_text(skey, encoding="utf-8")
                    _upsert(manifest, prev_done.model_copy(update={
                        "title": cand.suggested_title, "description": cand.description,
                        "hashtags": cand.hashtags, "score": cand.scores.final, "filler": cand.filler,
                    }))
                    write_atomic(manifest_path, manifest.model_dump_json(indent=2))
                    log(f"[render {cand.id}] already done, keeping it")
                    log(f"[qa {cand.id}] OK (reused)")
                    continue
            # AI caption check first (misheard names, slang), then the user's own word edits on top.
            from .subtitle_ai import caption_fixes
            ai_fix = caption_fixes(clips_dir, cand.id, analysis.words, cand.start, cand.end, cfg,
                                   context=getattr(analysis.source, "title", None) or "",
                                   log=lambda m, c=cand: log(f"[captions {c.id}] {m}"),
                                   audio_path=_caption_audio(project_dir, analysis))
            src_words = apply_word_edits(apply_word_edits(analysis.words, ai_fix), edits.get("words") or {})
            # Smart cuts: tighten pauses (cut, speed up or keep each one), then run the
            # rest of the edit on that tightened clip so everything stays in sync.
            ana, orig_window = analysis, None
            tight = None
            if (cfg.smart_cuts or cfg.cold_open or cfg.pace) and not cand.filler and not cand.part_index:
                from .stages.smartcut import plan_timeline, rebuild
                try:
                    segs = [(cand.start, cand.end, 1.0)]
                    if cfg.smart_cuts or cfg.pace:
                        segs = plan_timeline(src_words, cand.start, cand.end, str(analysis.source.path),
                                             list(analysis.scene_cuts or []), bool(analysis.source.has_audio),
                                             lambda m, c=cand: log(f"[cuts {c.id}] {m}"), pace=cfg.pace)
                    hook = None
                    if cfg.cold_open:
                        from .stages.hook import choose as choose_hook
                        hook = choose_hook(cand, src_words, str(analysis.source.path), clips_dir, cfg,
                                           title_hint=getattr(analysis.source, "title", None) or "",
                                           log=lambda m, c=cand: log(f"[hook {c.id}] {m}"))
                        if hook:
                            log(f"[hook {cand.id}] opens on: {hook['text'][:70]!r}")
                            segs = [(hook["start"], hook["end"], 1.0)] + segs
                            if hook.get("titles") and not cand.suggested_title:
                                cand = cand.model_copy(update={"suggested_title": hook["titles"][0]})
                        else:
                            log(f"[hook {cand.id}] no line strong enough; the clip opens as it is")
                    if hook or not (len(segs) <= 1 and segs[0][2] == 1.0):
                        tight = rebuild(analysis, cand, src_words, segs, clips_dir, mark_first_join=bool(hook))
                except Exception as exc:  # noqa: BLE001 - a clip without these edits beats a failed clip
                    log(f"[cuts {cand.id}] skipped ({str(exc)[:120]})")
                    tight = None
                if tight:
                    orig_window = (cand.start, cand.end)
                    ana, cand, src_words = tight
            title = mapping.get(cand.suggested_title, cand.suggested_title) if (lang and cand.suggested_title) else None
            plan = build_plan(
                cand, ana.source.path, aspect=cfg.aspect,
                caption_style_id=style.id, normalize_audio=cfg.normalize_audio,
                words=src_words, source_duration=ana.source.duration,
                lead_pad=cfg.lead_pad_s, tail_pad=cfg.tail_pad_s,
                effects=_effects_for(cand, cfg, title),
                denoise=cfg.denoise,
                # extra picks and sequential parts are time windows, not speech: never trim them
                trim_silence=cfg.trim_silence and not cand.filler and not cand.part_index,
                strip_metadata=cfg.clean_metadata,
                exact=bool(cand.part_index) or user_trim or cfg.mode == "recap",
                src_w=ana.source.width, src_h=ana.source.height,
            )
            mp4_path = clips_dir / f"{cand.id}.mp4"
            # Per-clip choices from the editor win over the project's.
            if isinstance(edits.get("mirror"), bool):
                plan.effects.mirror = edits["mirror"]
            # Max edit: hard punch-ins that hold for each spoken line; colour look.
            from .stages.maxedit import punch_segments
            plan.effects.grade = cfg.grade
            if cfg.max_edit and cfg.aspect != "original":
                plan.effects.punches = punch_segments(
                    [w for w in src_words if w.end > plan.in_ and w.start < plan.out], plan.in_, plan.out)
            from .stages.overlay import clip_texts
            texts_in = edits.get("texts")
            if texts_in is None and cfg.mode in ("story", "recap"):  # story headings, commentary key points
                try:
                    texts_in = json.loads((project_dir / cfg.mode / "texts.json").read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    texts_in = None
            plan.effects.texts = clip_texts(texts_in, plan.in_, plan.duration)
            rx = edits.get("reaction") if isinstance(edits.get("reaction"), dict) else None
            rfile = clips_dir / str((rx or {}).get("file", ""))
            if rx and rfile.name.startswith(f"{cand.id}.reaction.") and rfile.exists():
                from .media import probe as _probe
                try:
                    has_a = _probe(rfile).has_audio
                except Exception:  # noqa: BLE001
                    has_a = False
                plan.effects.reaction = {
                    "path": str(rfile), "has_audio": has_a,
                    "pos": rx.get("pos") if rx.get("pos") in ("tl", "tr", "bl", "br", "top", "bottom") else "tr",
                    "audio": "mute" if rx.get("audio") == "mute" else "mix",
                }
            key = _render_key(plan, cfg, style, lang, edits)
            key_path = clips_dir / f"{cand.id}.key"
            prev = previous.get(cand.id)
            # A clip with a recorded reaction already in it: the recording was deleted, so a
            # project-wide restyle leaves this clip as it is (only editing this clip re-renders it).
            rx_done = edits.get("reaction") if isinstance(edits.get("reaction"), dict) else {}
            if (rx_done.get("baked") and not rx_done.get("file") and cand.id not in (explicit or set())
                    and prev and prev.status == "ready" and mp4_path.exists()):
                _upsert(manifest, prev.model_copy(update={"score": cand.scores.final, "filler": cand.filler}))
                write_atomic(manifest_path, manifest.model_dump_json(indent=2))
                log(f"[render {cand.id}] has your reaction in it, kept as it is")
                log(f"[qa {cand.id}] OK (reused)")
                continue
            needs_clean = (cfg.mode == "recap" and cfg.recap_clean_copy
                           and not mp4_path.with_name(f"{cand.id}.clean.mp4").exists())  # older recaps
            if (prev and prev.status == "ready" and mp4_path.exists() and key_path.exists() and not needs_clean
                    and key_path.read_text(encoding="utf-8").strip() == key):
                out = prev.model_copy(update={
                    "title": cand.suggested_title, "description": cand.description,
                    "hashtags": cand.hashtags, "score": cand.scores.final, "filler": cand.filler,
                })
                _upsert(manifest, out)
                write_atomic(manifest_path, manifest.model_dump_json(indent=2))
                log(f"[render {cand.id}] unchanged, reusing the finished clip")
                log(f"[qa {cand.id}] OK (reused)")
                continue

            speech = [(s.start - plan.in_, s.end - plan.in_) for s in ana.speech_segments
                      if s.end > plan.in_ and s.start < plan.out] if ana.speech_segments else None
            # A layout locked on this clip in the editor turns smart framing on for it.
            clip_layout = edits.get("layout") if edits.get("layout") in ("auto", "solo", "duo", "reaction", "context", "trio") else None
            rmode = "smart" if clip_layout else cfg.reframe_mode
            if cfg.aspect == "original":  # the video as it is: whole frame, no crop, no tracking zoom
                clip_layout, rmode = None, "fit"
            elif cfg.mode in ("recap", "story") and not clip_layout and ana.source.width and ana.source.height \
                    and abs(plan.out_w / plan.out_h - ana.source.width / ana.source.height) < 0.03:
                # same shape in and out (a 16:9 film recapped as 16:9): nothing to reframe, so no
                # face tracking (it took minutes on a long recap and changed nothing)
                rmode = "fit"
            reframe(ana.source, plan, mode=rmode, scene_cuts=ana.scene_cuts,
                    progress=lambda m, c=cand: log(f"[reframe {c.id}] {m}"), speech=speech,
                    layout_lock=clip_layout or cfg.layout_lock, border=cfg.borders,
                    # a layout locked on one clip in the editor stays; a project choice is a preference
                    layout_strict=bool(clip_layout) or cfg.layout_strict,
                    face_model=resolve_face_model(cfg.face_model, cfg.whisper_model))

            # Split screen: captions sit on the seam between speakers, never over a face.
            cap_style = style
            if plan.layout == "smart" and cfg.caption_y is None:  # under the faces, above the bottom edge
                cap_style = dataclasses.replace(style, alignment=2, margin_v_frac=0.09)
            elif plan.layout == "split" and style.alignment != 5 and cfg.caption_y is None:  # your chosen position wins
                cap_style = dataclasses.replace(style, alignment=5, margin_v_frac=0.0)

            words = src_words
            clip_sents = clip_sentences(ana, plan.in_, plan.out)
            if edits.get("words"):  # captions/subtitles follow the corrected words
                from .text import segment_sentences

                clip_sents = segment_sentences([w for w in src_words if w.end > plan.in_ and w.start < plan.out])
            if lang:
                clip_sents = translated_sentences(clip_sents, mapping)
                words = synth_words(clip_sents, lang)
            ass_path = clips_dir / f"{cand.id}.ass"
            cap = build_ass(words, plan, cap_style, ass_path, joiner="" if lang in NO_SPACE else " ")
            if plan.effects.texts:
                from .stages.overlay import append_texts
                append_texts(ass_path, plan.effects.texts, plan.out_w, plan.out_h, font=style.font)
            rx_edit = edits.get("reaction") if isinstance(edits.get("reaction"), dict) else {}
            manual = edits.get("sfx")
            if isinstance(manual, list) and ana.source.has_audio:  # hand-placed in the editor
                from .stages.sfx import manual_events

                plan.effects.sfx_events = manual_events(manual, plan.in_, plan.duration)
            elif cfg.sfx in ("subtle", "punchy") and ana.source.has_audio:
                from .media import word_loudness
                from .stages.sfx import emphasis_moments, plan_events

                cuts = [c - plan.in_ for c in ana.scene_cuts if plan.in_ < c < plan.out]
                cw = [(w.start - plan.in_, w.end - plan.in_, w.text) for w in src_words
                      if w.start >= plan.in_ and w.end <= plan.out]
                try:
                    loud = word_loudness(ana.source.path, plan.in_, plan.out, [(a, b) for a, b, _ in cw])
                except Exception:  # noqa: BLE001 - emphasis is a nice-to-have
                    loud = []
                emphasis = emphasis_moments(cw, loud, plan.duration)
                plan.effects.sfx_events = plan_events(cfg.sfx, plan.duration, bool(plan.effects.hook_title),
                                                      cap.cue_starts or [], cuts, emphasis=emphasis)

            np_ass = None
            if plan.effects.overlays and plan.effects.overlays.now_playing:
                from .stages.overlay import now_playing_ass

                np_ass = now_playing_ass(plan.effects.overlays.now_playing, plan.out_w, plan.out_h,
                                         plan.duration, clips_dir / f"{cand.id}.np.ass", font=style.font)

            # Reaction with talking pauses: render the clip alone, then lengthen it
            # (freeze + quiet at each pause) and lay the continuous reaction over it.
            from .stages.reaction_holds import clean_holds, compose as compose_holds
            holds = clean_holds(rx_edit.get("holds"), plan.duration) if plan.effects.reaction else []
            rx_for_holds = plan.effects.reaction if holds else None
            if holds:
                plan.effects.reaction = None
            plan.effects.broll = _broll_for(cand, plan, ana, edits, broll_queries, cfg, clips_dir, log)
            plan.effects.music = _music_for(cand, cfg, music_style, log) if ana.source.has_audio else None
            render_clip(plan, mp4_path, ass_path=ass_path, has_audio=ana.source.has_audio,
                        progress=lambda m, c=cand: log(f"[render {c.id}] {m}"), np_ass_path=np_ass)
            if cfg.mode == "recap" and cfg.recap_clean_copy:
                _render_clean_copy(plan, mp4_path, ana.source.has_audio, log, cand.id)
            if holds:
                log(f"[render {cand.id}] adding your reaction with {len(holds)} talking pause(s)")
                tmp = mp4_path.with_name(f"{cand.id}.holds.mp4")
                compose_holds(mp4_path, Path(rx_for_holds["path"]), holds, rx_for_holds["pos"], rx_for_holds["audio"],
                              plan.out_w, plan.out_h, bool(ana.source.has_audio), bool(rx_for_holds["has_audio"]),
                              tmp, plan.duration)
                tmp.replace(mp4_path)
                plan.effects.reaction = rx_for_holds
            # Reaction emoji tapped while recording float up at those moments (final timeline).
            if plan.effects.reaction:
                from .stages import emoji_float
                final_dur = plan.duration + sum(d for _at, d in holds)
                floats = emoji_float.clean(rx_edit.get("stamps"), final_dur)
                if floats:
                    log(f"[render {cand.id}] adding {len(floats)} reaction emoji")
                    tmp = mp4_path.with_name(f"{cand.id}.emoji.mp4")
                    emoji_float.apply(mp4_path, floats, tmp, plan.out_w, plan.out_h, final_dur)
                    tmp.replace(mp4_path)

            # Last step on the file: clean container metadata and honest tags (title, creator,
            # and for recaps a credit to the reviewed work).
            if cfg.clean_metadata or cfg.creator:
                from .metadata import finalize, tags_for

                credit = None
                if cfg.mode == "recap":
                    film = _film_title(project_dir)
                    credit = f"Commentary and review of {film}" if film else "Commentary and review"
                if not finalize(mp4_path, tags_for(cand.suggested_title, cfg.creator, credit), strip=cfg.clean_metadata):
                    log(f"[render {cand.id}] couldn't rewrite the file's metadata; kept as rendered")

            # We don't keep reaction recordings: once the clip is made, delete the raw file
            # and note that the reaction is now part of the clip.
            if plan.effects.reaction:
                try:
                    Path(plan.effects.reaction["path"]).unlink(missing_ok=True)
                    ed_path = clips_dir / f"{cand.id}.edits.json"
                    ed = json.loads(ed_path.read_text(encoding="utf-8")) if ed_path.exists() else {}
                    if isinstance(ed.get("reaction"), dict):
                        ed["reaction"] = {**ed["reaction"], "file": None, "baked": True}
                        write_atomic(ed_path, json.dumps(ed))
                    log(f"[render {cand.id}] reaction added; the recording was deleted")
                except OSError:
                    pass

            srt_path = clips_dir / f"{cand.id}.srt"
            orig_sents = clip_sents if (edits.get("words") and not lang) else clip_sentences(ana, plan.in_, plan.out)
            write_srt(orig_sents, srt_path, offset=plan.in_, clip_end=plan.out)
            if lang:
                write_srt(clip_sents, clips_dir / f"{cand.id}.{lang}.srt", offset=plan.in_, clip_end=plan.out)

            write_atomic(clips_dir / f"{cand.id}.plan.json", plan.model_dump_json(indent=2, by_alias=True))

            report = qa_clip(mp4_path, plan, captions_fit=cap.fits, extra_s=sum(d for _at, d in holds))
            out.path = str(mp4_path)
            out.srt_path = str(srt_path)
            out.title = cand.suggested_title
            out.description = cand.description
            out.hashtags = cand.hashtags
            out.transcript = (" ".join(w.text for w in src_words if w.end > plan.in_ and w.start < plan.out)
                              if edits.get("words") else cand.transcript)[:1200]
            out.summary = _clip_summary(out.transcript, cand.description)
            out.reason = (cand.scores.llm.reason if cand.scores.llm
                          else f"A big moment: {cand.visual}." if cand.visual
                          else FILLER_REASON if cand.filler
                          else _why_chosen(out.transcript, plan.out - plan.in_, cand.scores))
            out.start = orig_window[0] if orig_window else plan.in_
            out.end = orig_window[1] if orig_window else plan.out
            out.score = cand.scores.final
            out.layout = plan.layout
            out.qa = report
            out.status = "ready" if report.passed else "failed"

            thumb = extract_poster(mp4_path, clips_dir / f"{cand.id}.jpg",
                                   at=min(1.0, plan.duration / 2))
            if thumb is not None:
                out.thumb = str(thumb)

            if report.passed:
                key_path.write_text(key, encoding="utf-8")
                skey_path.write_text(skey, encoding="utf-8")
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
