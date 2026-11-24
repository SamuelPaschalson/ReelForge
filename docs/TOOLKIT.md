# Toolkit Evaluation — the 20 repos from @e1genqq

> Companion to [`SPEC.md`](./SPEC.md). Each repo judged against **our** reality: Core Clip Engine first, Windows + Python 3.13, **no GPU**, local-first, MySQL. Verdicts are engineering calls, not popularity.

**Legend:** 🟢 Keep (use now) · 🟡 Later (Phase 2+) · 🔵 Study (borrow ideas, don't depend) · ⚪ Skip (not applicable to our engine)

| # | Repo | What it is | Verdict | Why |
|---|------|------------|---------|-----|
| 04 | **yt-dlp** | Download source videos | 🟢 Keep | URL ingestion for stage 1. Python, pip-installable, maintained. Gate behind rights-attestation (§10). |
| 10 | **faster-whisper** | Local transcription | 🟢 Keep | **Core.** CTranslate2 backend → runs on CPU, **no Torch**, word-level timestamps. The chosen transcription engine. |
| 08 | **PySceneDetect** | Scene-change detection | 🟢 Keep | Clean clip boundaries (stage 3) + black-frame QA (stage 7). Light deps, 3.13-safe. |
| 12 | **Silero VAD** | Speech-segment detection | 🟢 Keep | Drives candidate boundaries + silence trimming. Lightweight (ONNX runtime option avoids Torch). |
| 14 | **OpenCV** | Vision / crop logic | 🟢 Keep | Reframe crop math, **face-detection fallback** (DNN/Haar) when MediaPipe is unavailable, frame sampling for QA. Wheels available for 3.13. |
| 20 | **FFmpeg** | Cut, crop, mix, encode | 🟢 Keep | **The render backbone** (stages 1,8). Must be installed on PATH — currently missing on dev machine. |
| 13 | **MediaPipe** | Face / landmark tracking | 🟡 Later / optional | Best-quality face tracking for reframing, **but** Windows wheels for Python 3.13 are unreliable and it can pull heavy deps. Use *if installable*; otherwise OpenCV fallback. Never a hard dependency. |
| 09 | **Auto-Editor** | Remove silence / dead air | 🟡 Later | Useful for tightening clips. We already get VAD from Silero; fold silence-trim into our pipeline rather than shelling to another CLI. Revisit as an optional post-filter. |
| 11 | **WhisperX** | Word timing + diarization | 🔵 Study | Its word-alignment is nice, but it needs **Torch + pyannote + HF token** — painful on no-GPU/3.13/Windows. faster-whisper already gives word timings. Adopt **only** when we need speaker diarization (multi-speaker layouts, Phase 2). |
| 02 | **ClipsAI** | Long video → clips + reframe | 🔵 Study | Closest overlap with our engine. Good reference for transcript-driven clipping and resize logic, but opinionated and heavy (whisperx/pyannote). Borrow the *approach*, keep our own orchestration + hybrid scoring. |
| 03 | **FunClip** | Transcript-based clip selection | 🔵 Study | Nice LLM-assisted selection UX, but built on FunASR (Alibaba, Chinese-centric) + Gradio. Study the selection flow; don't take the dependency. |
| 19 | **Remotion** | React video compositions | 🟡 Later | Reserved for Phase 2 **animated caption templates / branded intros**. For v1, ASS+libass burns captions faster with no Node render farm. Keep for the template engine. |
| 01 | **Remotion Skills** | Agent guidance for Remotion | 🟡 Later | Only relevant once we adopt Remotion (Phase 2). Bookmark. |
| 18 | **OpenCut** | Web timeline editor | 🟡 Later | Strong reference / possible base for the **browser editor** (Phase 2 "Editing Studio"). Our EditPlan JSON is designed to be what such an editor manipulates. Not needed for the engine. |
| 17 | **MoviePy** | Script video edits in Python | ⚪ Skip (core) | Wraps FFmpeg but is slower and less predictable for frame-accurate cuts. We call FFmpeg directly for reliability/performance. Could appear later for quick comps only. |
| 15 | **Subtitle Edit** | Fix/style subtitles (GUI) | ⚪ Skip | Windows .NET desktop app, not a library. We generate/style SRT/ASS programmatically. |
| 16 | **LosslessCut** | Trim without re-encode (GUI) | ⚪ Skip | Electron GUI. We do programmatic stream-copy trims via FFmpeg where lossless cutting helps. |
| 07 | **OBS Studio** | Record gameplay/reactions | ⚪ Skip | A capture application for creators, not an automation library. Out of scope for an ingestion-based engine. |
| 05 | **TwitchDownloader** | Twitch VODs/clips/chat | ⚪ Skip (v1) | Niche ingestion source. Add later as an optional ingest adapter if Twitch creators become a target. |
| 06 | **Streamlink** | Capture live streams | ⚪ Skip (v1) | Live-capture is a different ingestion mode; defer until there's demand. |

## What this means for the engine

**Confirmed-installable core (covers 100% of the first-milestone acceptance criteria, zero GPU, zero API keys):**

```
faster-whisper   # transcribe (CPU)
silero-vad       # speech segments
scenedetect      # scene cuts + QA
opencv-python    # reframe + face fallback + QA
yt-dlp           # URL ingest
+ FFmpeg binary  # cut / crop / caption burn / encode
+ pydantic, typer
```

**Enhancements, gated behind capability checks (never block the build):** MediaPipe (better face tracking), an LLM key (better clip selection), Auto-Editor (tighter silence removal).

**Phase 2 and beyond (kept, not used now):** Remotion + Remotion Skills (animated/branded templates), OpenCut (browser editor base), WhisperX (diarization for multi-speaker layouts).

**Not for us:** OBS, Streamlink, TwitchDownloader (v1), Subtitle Edit, LosslessCut (GUIs), MoviePy (we use FFmpeg directly).

> Net: the X post's value isn't "glue 20 tools together" — it's that **6 of them form a complete, dependency-light spine** for the one workflow that matters, and the rest are either enhancements we gate or references for later phases.
