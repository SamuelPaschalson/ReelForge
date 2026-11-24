# ReelForge — Engineering Specification (v0.1)

> Status: **Draft for review** · Date: 2026-11-23 · Author: engineering
> Scope of this document: the **Core Clip Engine** (first milestone) and the architecture it slots into. The full SaaS (auth, billing, multi-channel, publishing, browser editor, analytics) is described in `tool.txt` and summarised here only where it constrains engine design.

---

## 0. TL;DR

We are **not** building the 6-workspace SaaS up front. We are building one thing and making it exceptionally reliable:

> **Long video (file or URL) → transcript → auto-selected clips → 9:16 reframe with face tracking → styled burned-in captions → exported MP4s + SRT.**

This is the blueprint's own stated first milestone. Everything else is scaffolding we add *around* a proven engine.

**Stack for this slice:** Python pipeline (the media/AI work is all Python/native), `faster-whisper` for local CPU transcription, FFmpeg for all cutting/reframing/encoding, hybrid heuristic+LLM clip selection. A thin API + React/Vite UI and MySQL persistence are designed here but built *after* the engine works from the CLI.

**Guiding principle (from the blueprint, and correct):**
> AI decides *what* to create. Deterministic media processing decides *how* to render it.
An LLM never touches pixels. It emits a structured **edit plan**; FFmpeg executes it; we validate the output.

---

## 1. Locked decisions

| Decision | Choice | Rationale |
|---|---|---|
| Build order | Spec → Core Clip Engine → SaaS shell | Prove the hard part (reliable clipping) before investing in auth/billing/UI that are worthless without it. |
| Database | **MySQL** | Chosen by product owner; adequate for the relational + JSON (MySQL `JSON` columns) needs here. |
| Transcription | **Local `faster-whisper`** (CPU) | No GPU on dev machine; CTranslate2 backend runs on CPU with no Torch dependency, no per-minute cost, keeps audio private. |
| Clip selection | **Hybrid** heuristic + LLM | Heuristic generates deterministic candidates and a baseline score locally (works with zero keys); LLM re-ranks/refines when a key is present. |
| Captions (v1) | **ASS subtitles burned via FFmpeg/libass** | Supports styling, positioning, word-level highlight, safe-area. Far simpler and faster than a Remotion render farm for v1. Remotion reserved for Phase 2 animated templates. |
| Reframe | Face-aware crop via detection + smoothing → FFmpeg crop/scale | Deterministic, testable; LLM not involved. |

## 2. Environment (dev machine, verified 2026-11-23)

- Python **3.13.14**, pip 26 · Node **22** / npm 10 · git 2.37 · Windows 11
- **FFmpeg: NOT installed** → required before engine runs (`winget install Gyan.FFmpeg` or static build on PATH).
- **No NVIDIA GPU** → transcription + face detection are CPU-bound. A 1-hour source transcribes in a few minutes with the `small`/`base` model. Acceptable for v1; document expected timings.
- **Python 3.13 wheel risk**: `mediapipe` and `torch` do not reliably ship Windows wheels for 3.13 yet. Mitigations in §9. `faster-whisper`, `opencv-python`, `scenedetect` are fine.

## 3. First milestone — definition of done

A user runs one command (CLI) on a 30–90 min video and reliably gets back a folder of short-form clips good enough to post. Concretely:

**Acceptance criteria**
1. Accepts a local file (`mp4/mov/mkv/webm/m4v`, audio `mp3/wav`) **or** a YouTube URL (via yt-dlp, with the copyright/ToS caveat in §10).
2. Produces a word-level transcript (`.srt` + internal JSON) with timings within ~±200ms.
3. Selects **8–15** candidate clips, each:
   - 15–90s (configurable),
   - **starts and ends on sentence boundaries** (never mid-word),
   - de-overlapped, ranked by score.
4. Each clip is reframed to **9:16** (configurable 1:1 / 4:5 / 16:9) keeping the active speaker's face in frame, with smoothed (non-jittery) motion.
5. Each clip has **burned-in captions** in a chosen style, inside the safe area, synced to words.
6. Every output passes **QA validation** (§7) — no black-only video, has audio, no caption overflow, duration within tolerance. A render is "done" only after QA passes, not because FFmpeg exited 0.
7. Fully re-runnable: re-styling captions or changing aspect ratio **regenerates from the stored edit plan without re-transcribing** (non-destructive, §6).
8. Runs with **zero API keys** (heuristic path). With an LLM key set, clip quality improves (LLM path) — no code change, just config.

**Explicitly out of scope for this milestone:** auth, billing/credits, multi-tenant, social publishing/OAuth, browser editor, AI video *generation*, analytics, voice/thumbnail studios.

## 4. Pipeline architecture

Modular stages. Each stage reads and writes typed artifacts (Pydantic models → JSON sidecars), so any stage is independently testable and the pipeline is resumable. The engine runs as a CLI first; the same stage functions are later invoked by BullMQ-style workers behind the API.

```
INPUT (file | URL)
  │
  ▼
[1] INGEST            yt-dlp (URL) / ffprobe → normalized source.mp4 + metadata
  │
  ▼
[2] TRANSCRIBE        faster-whisper → words[] with (start,end,text), language
  │
  ▼
[3] ANALYZE           Silero VAD (speech segs) + PySceneDetect (scene cuts)
  │                   + sentence segmentation  → analysis.json
  │
  ▼
[4] SELECT            candidate generation (deterministic) →
  │                   heuristic score  → [optional] LLM re-score/refine
  │                   → clips[] (ranked, de-overlapped)
  ▼
[5] PLAN              per clip: build EditPlan (source, in/out, crop keyframes,
  │                   caption style, aspect, audio)  — the non-destructive record
  ▼
[6] REFRAME           face detection per sampled frame → smoothed crop track
  │                   (written into EditPlan.crop_keyframes)
  ▼
[7] CAPTION           words → ASS file (style, word highlight, safe-area)
  │
  ▼
[8] RENDER            FFmpeg: trim → crop/scale → burn ASS → encode  → clip_NN.mp4
  │
  ▼
[9] QA                validate each output; mark pass/fail + reasons
  │
  ▼
OUTPUT  out/<project>/clips/clip_01.mp4 … + .srt + manifest.json
```

### Stage contracts (authoritative types live in `engine/reelforge/schemas.py`)

```jsonc
// analysis.json  (output of stages 2–3)
{
  "source": { "path": "…/source.mp4", "duration": 3600.0, "width": 1920, "height": 1080, "fps": 30, "has_audio": true },
  "language": "en",
  "words": [ { "start": 12.34, "end": 12.61, "text": "So" }, … ],
  "sentences": [ { "start": 12.34, "end": 18.90, "text": "So the first thing is…" }, … ],
  "speech_segments": [ { "start": 0.0, "end": 45.2 }, … ],   // Silero VAD
  "scene_cuts": [ 0.0, 45.2, 91.7, … ]                        // PySceneDetect (seconds)
}
```

```jsonc
// clip candidate / clip  (output of stage 4)
{
  "id": "clip_01",
  "start": 125.5, "end": 184.2, "duration": 58.7,
  "transcript": "…",
  "scores": {
    "heuristic": { "duration_fit": 0.9, "sentence_complete": 1.0, "speech_density": 0.8, "hook": 0.6, "total": 0.82 },
    "llm": { "hook": 85, "completeness": 90, "info_value": 80, "standalone": true, "total": 86, "reason": "Strong opening question, resolves within the clip." },
    "final": 0.84
  },
  "suggested_title": "Why most creators quit in year one",
  "suggested_caption_platform": { "tiktok": "…", "youtube": "…" }
}
```

```jsonc
// EditPlan  (stage 5 — the non-destructive source of truth, §6)
{
  "source_asset": "source.mp4",
  "in": 125.5, "out": 184.2,
  "aspect": "9:16", "out_w": 1080, "out_h": 1920,
  "crop_keyframes": [ { "t": 0.0, "x": 640, "y": 0, "w": 608, "h": 1080 }, … ],
  "caption_style_id": "bold_center",
  "audio": { "normalize_lufs": -14, "denoise": false },
  "words_ref": "analysis.json#words"   // captions rebuilt from here, not duplicated
}
```

## 5. Clip selection — the hybrid design

This is the quality-defining subsystem. Two layers, always the first, optionally the second.

**Layer A — candidate generation (deterministic, local, no key):**
1. Build sentence list from word timings.
2. Form candidate windows by growing from sentence starts up to the target duration band (default 15–90s), **snapping both ends to sentence boundaries**.
3. Prefer windows whose boundaries align with VAD silence gaps and/or scene cuts (clean entrances/exits).
4. Reject windows that start mid-sentence or end on a trailing conjunction (`and`, `but`, `so`, `because`…).

**Layer B — scoring:**
- **Heuristic score (always):** weighted blend of duration-fit, sentence-completeness, speech density (speech time / window), hook signal (question/number/strong opener in first sentence), and boundary cleanliness. Deterministic, explainable.
- **LLM score (when `REELFORGE_LLM_*` configured):** batch candidate transcripts to the LLM with a rubric — opening hook, narrative completeness, information value, emotional pull, standalone context (penalise context-dependent clips), duration suitability — returns 0–100 + reason + suggested title + per-platform caption. Provider-agnostic adapter (Claude / OpenAI / Gemini).
- **Final score:** if LLM present, `final = 0.4*heuristic + 0.6*llm_normalised`; else `final = heuristic`. Tunable weights in config.

**Selection:** sort by final, greedily pick top-N while enforcing a minimum gap / no-overlap, return 8–15.

**Prompt-driven mode (fast follow):** also accept a natural-language instruction ("find every section about money", "funny moments") that biases/filters the LLM layer. Designed for now, implemented right after the baseline works.

## 6. Non-destructive editing model

Hard rule from the blueprint, enforced here: **the original media is never modified.** We store the source once and an **EditPlan** (§4) describing every transformation. Consequences:
- Changing caption style, aspect ratio, or crop = edit the plan + re-run RENDER only. **No re-ingest, no re-transcribe.**
- Transcripts/analysis are computed once and reused (also the main cost-control lever, §10).
- Clips, versions and (later) collaborative edits are just alternate EditPlans over the same source.
- The eventual browser editor edits the EditPlan JSON; the render path is identical to the engine's.

## 7. Quality assurance (render is not "done" until this passes)

Per rendered clip, automatically check:
- **Not black / not frozen:** sample N frames; reject if all near-black or near-identical (OpenCV mean/variance).
- **Has audio:** ffprobe audio stream present and non-silent.
- **Duration within tolerance** of the plan (±0.3s).
- **Caption fit:** rendered caption lines do not exceed safe-area width (checked at ASS generation time via wrap + max-lines).
- **Encoding valid:** ffprobe parses output, moov atom present, playable.
Failures are recorded with reasons in `manifest.json`; the clip is flagged, not silently shipped.

## 8. Data model (MySQL)

The engine slice works purely from files (JSON sidecars + media) and does **not require a DB to run**. The schema below is for the API/persistence layer that wraps the engine next, and is forward-compatible with the full SaaS. Full DDL: [`db/schema.sql`](../db/schema.sql).

Core tables needed to persist engine output:

| Table | Purpose |
|---|---|
| `projects` | One source + its derived work. |
| `media_assets` | Original uploads and generated clips (path/R2 key, kind, dims, duration). |
| `transcripts` | Word/sentence JSON (`JSON` column) + language. |
| `video_analysis` | VAD segments, scene cuts, cached analysis (`JSON`). |
| `clip_candidates` | Suggested moments + scores (`JSON`). |
| `clips` | Selected/rendered clips + status + QA result. |
| `edit_plans` | Non-destructive EditPlan per clip (`JSON`). |
| `subtitle_styles` | Reusable caption presets. |
| `processing_jobs` | Stage, status, progress, error, retries (observability). |

Forward (SaaS, not built now, scoped in `schema.sql` comments): `users`, `workspaces`, `workspace_members`, `subscriptions`, `credit_transactions`, `brand_profiles`, `social_accounts`, `publishing_jobs`, `published_posts`, `analytics_snapshots`, `audit_logs`. **Every customer-owned row carries `workspace_id`** when the SaaS layer lands.

## 9. Tech stack & repo structure

**Engine (now):** Python 3.13, `faster-whisper`, `silero-vad`, `scenedetect`, `opencv-python`, `yt-dlp`, FFmpeg (binary), Pydantic (contracts), Typer (CLI). MediaPipe *optional* behind a capability check.

**API + UI (next):** Node 22 + Express + Prisma/Drizzle (MySQL), React + Vite + Tailwind + shadcn/ui. The API shells out to / queues the Python engine (BullMQ + Redis later; a simple in-process runner first).

**Python 3.13 risk handling:** pin a known-good set; if `mediapipe`/`torch` wheels are unavailable for 3.13 on Windows, (a) face detection falls back to OpenCV's DNN/Haar detector (no MediaPipe, no Torch), and (b) we provide a `py -3.12` venv path as documented fallback. The engine must run with **faster-whisper + opencv + scenedetect + yt-dlp alone** — these are confirmed-installable and cover the acceptance criteria. MediaPipe is an enhancement, never a hard dependency.

```
YT-tool/
├─ docs/
│  ├─ SPEC.md            ← this file
│  └─ TOOLKIT.md         ← the 20-repo evaluation
├─ db/
│  └─ schema.sql         ← MySQL DDL (engine tables + SaaS forward-scope)
├─ engine/               ← Python pipeline (built next)
│  ├─ reelforge/
│  │  ├─ schemas.py      ← Pydantic contracts (authoritative types)
│  │  ├─ config.py
│  │  ├─ ingest/  transcribe/  analyze/  select/  reframe/  caption/  render/  qa/
│  │  ├─ pipeline.py     ← orchestrates stages, resumable
│  │  └─ cli.py          ← `reelforge run <input> --aspect 9:16 --n 12`
│  ├─ requirements.txt
│  └─ pyproject.toml
└─ (later) apps/web (React+Vite)  ·  apps/api (Express)  ·  worker/
```

## 10. Risks & decisions already settled

- **Copyright / URL ingestion.** yt-dlp can download arbitrary videos; that is a legal/ToS liability. Policy: URL import is allowed but the user attests they have rights; we never bypass platform DRM/restrictions. YouTube Data API is for metadata, not a download service. (Blueprint §12.)
- **CPU performance.** No GPU → set expectations in docs; default to `small` model; allow `base` for speed and `medium` when a GPU exists. Transcription is cached (never repeated for the same source).
- **Cost control.** Transcribe/analyse once, reuse forever (non-destructive model enables this). LLM used only for the small candidate set, not the whole transcript. Cheap model for scoring, reserve stronger models for prompt-driven search.
- **MediaPipe/Torch on 3.13.** Mitigated by OpenCV fallback (§9); not on the critical path.
- **QA.** Enforced (§7) — the blueprint explicitly warns against treating FFmpeg exit 0 as success.

## 11. Open questions (do not block engine build)

1. **LLM provider default** when a key *is* present — Claude, OpenAI, or Gemini? (Adapter is provider-agnostic; just need a default + which key env var to document.)
2. **Caption style defaults** — how many presets to ship in v1 (suggest 3: bold-center "Hormozi-style", clean-lower-third, karaoke-highlight)?
3. **Output target** — local `out/` folder only for v1 (assumed yes), with R2/S3 wiring deferred to the API layer?

Defaults assumed above so the engine build can proceed; override any of these and I'll adjust.

## 12. Build order from here

1. **Engine skeleton + contracts** (`schemas.py`, `config.py`, `cli.py`, `pipeline.py`) + FFmpeg install doc.
2. **Ingest + Transcribe** → working transcript/SRT on a real file. (First visible result.)
3. **Analyze + Select (heuristic)** → candidate clips, no key needed.
4. **Reframe + Caption + Render** → first watchable 9:16 captioned clip.
5. **QA + manifest** → reliability gate.
6. **LLM scoring layer** → quality lift behind config.
7. Only then: MySQL persistence + Express API + React/Vite UI.

Steps 1–5 are the milestone. We review after each of 2 and 4 (the first points where you can *see* output).
