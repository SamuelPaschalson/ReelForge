# ReelForge

Turn a long video (file or URL) into ranked, reframed, captioned short-form clips — with a clean web interface on top of a local processing engine.

> Working name, provisional. Full product vision in [`tool.txt`](./tool.txt); what's built is the **Core Clip Engine** plus a **web UI**.

## What works today

**Engine** (`engine/`, Python): ingest → transcribe (faster-whisper) → analyze (Silero VAD + scene cuts) → select clips (heuristic + optional Claude scoring) → reframe to vertical with **YuNet face tracking** → burn captions → export → QA. Runs locally, CPU-only, **no API keys required** (an `ANTHROPIC_API_KEY` only unlocks smarter clip selection).

**Web app** (`apps/`): upload a video or paste a link, pick aspect/captions, watch live stage progress, then browse, preview and download the generated clips.

```
apps/web  (React + Vite + Tailwind)  ──/api──▶  apps/api (Express)  ──spawns──▶  engine (Python)
```

## Docs

- [`docs/SPEC.md`](./docs/SPEC.md) — engineering spec (pipeline, contracts, data model, build order)
- [`docs/TOOLKIT.md`](./docs/TOOLKIT.md) — evaluation of the 20 open-source tools
- [`db/schema.sql`](./db/schema.sql) — MySQL schema (for the persistence layer)

## Prerequisites

- **Python 3.12/3.13** and **Node 20+**
- **FFmpeg on PATH** (`winget install Gyan.FFmpeg`)
- Engine Python deps installed into `engine/.venv` (see below)

## Run it

```bash
# 1. Engine (once) — create venv + install deps
cd engine
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # (Scripts on Windows, bin on POSIX)

# 2. API  (terminal A) — http://localhost:3001
cd apps/api && npm install && npm start

# 3. Web  (terminal B) — http://localhost:5173
cd apps/web && npm install && npm run dev
```

Open http://localhost:5173, drop a video (with speech), and generate clips.

### Engine CLI (no web needed)

```bash
cd engine
.venv/Scripts/python -m reelforge run path/to/video.mp4 --n 10 --aspect 9:16
.venv/Scripts/python -m reelforge doctor   # environment check
```

## Notes

- Face tracking on OpenCV 5 uses the YuNet model at `engine/models/*yunet*.onnx` (auto-detected; falls back to a centered crop if absent).
- The engine is transcript-driven: a video with **no speech** yields no clips by design.
- Clip selection: set `ANTHROPIC_API_KEY` to blend Claude scoring with the local heuristic.
