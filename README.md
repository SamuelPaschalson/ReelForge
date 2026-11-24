# ReelForge

AI video repurposing engine — turn a long video (file or URL) into ranked, reframed, captioned short-form clips.

> Working name, provisional. See the full product vision in [`tool.txt`](./tool.txt); what we're actually building first is the **Core Clip Engine**.

## Status

Day 0 — specification phase. No engine code yet.

## Docs

- [`docs/SPEC.md`](./docs/SPEC.md) — engineering spec: scope, pipeline, contracts, data model, build order.
- [`docs/TOOLKIT.md`](./docs/TOOLKIT.md) — evaluation of the 20 open-source tools (keep / later / study / skip).
- [`db/schema.sql`](./db/schema.sql) — MySQL schema for persisting engine output.

## The first milestone

> Long video → transcript → auto-selected clips → 9:16 face-aware reframe → styled captions → exported MP4s, running from one CLI command, with zero API keys required.

## Prerequisites (for the engine, once we build it)

- Python 3.12 or 3.13
- **FFmpeg on PATH** (`winget install Gyan.FFmpeg`) — not yet installed on this machine
- Optional: an LLM API key for smarter clip selection
