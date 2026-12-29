# RinDrow: Roadmap & Audit

_Last updated 2026-11-24._

## Milestones

| # | Milestone | Status |
|---|---|---|
| M1 | Core clip engine: ingest → transcribe → select → reframe → caption → render → QA | ✅ done |
| M2 | LLM scoring (Claude) | ✅ done, fixed in M4 (see audit) |
| M3 | Web UI (upload, progress, browse, download) | ✅ done |
| **M4** | **Hardening + quality pass** (this release, 0.2.0) | ✅ done |
| **M5** | **Publishing**: YouTube, TikTok, Instagram, Facebook, with queue, scheduling and idempotency | ✅ built and unit-tested; **needs live verification with real developer apps** |
| M6 | Creator workflow (see "Next") | ⏳ next |
| **M6a** | **Multi-user SaaS foundation**: accounts (email + Google), roles, plans, admin portal, platform keys in DB, per-user isolation | ✅ done (0.3.0) |
| M7 | Billing (Stripe), teams/workspaces, email verification + password reset, desktop app, cloud workers | 🔭 next |
| **M8** | **Video generation + autopilot**: explainer pilot (built), story videos, autopilot series, spending safety. Full plan: [GENERATION.md](GENERATION.md) | ⏳ in progress |

## M4: what the audit found and what was fixed

### Security
| Problem | Fix |
|---|---|
| API listened on every interface with `cors(*)`: anyone on the network could upload 2 GB files and run jobs | Binds 127.0.0.1 by default; CORS allow-list; replaced in 0.3.0 by real user accounts with server-side sessions |
| **SSRF**: any URL was handed to yt-dlp, so the server could be made to fetch cloud-metadata / LAN services | DNS-resolved allow-check against private, loopback, link-local and CGNAT ranges, IPv6 included (`ALLOW_PRIVATE_URLS` to opt out) |
| Project id not validated in file routes (`..%2F` traversal) | Strict id/clip-id regexes on every route |
| multer 1.x (known DoS CVEs), no file-type check, uploads never cleaned up | multer 2.x, extension allow-list, size limit with JSON 413, files removed on error/delete |
| Default Express error handler leaked stack traces | JSON error handler; 5xx details only with `DEBUG_ERRORS` |
| Transcripts could inject instructions into the LLM prompt | Transcripts fenced in tags and treated as data |

### Reliability
| Problem | Fix |
|---|---|
| No job queue: every request spawned Whisper immediately (10 uploads = 10 models, out of memory) | Bounded FIFO queue (`MAX_CONCURRENT_JOBS`, `MAX_QUEUED_JOBS`), queue position in the UI |
| No cancel; killing Python on Windows left FFmpeg running | Cancel kills the whole process tree (`taskkill /T` / process groups) |
| State was in-memory only; a restart lost every project, and the DB layer left jobs "running" forever | `job.json` per project, restored at boot; interrupted jobs become **Retry**, which resumes from cache |
| Refreshing the page lost the project (id lived only in React state) | Hash routing (`#/p/<id>`), project library |
| Double-submit / network retry created duplicate jobs | `Idempotency-Key` on create (and publish), persisted 24 h |
| Python stdout used the Windows codepage → `UnicodeDecodeError` on non-ASCII FFmpeg output | UTF-8 everywhere (`PYTHONIOENCODING`, explicit decode) |
| Half-written outputs after a crash | Atomic JSON writes; clips render to `.part.mp4` and are renamed |
| Unbounded stderr buffer; raw tracebacks shown to users | 64 KB cap; engine prints a clean `ERROR:` line; details are collapsible in the UI |
| Retried jobs paid for LLM scoring again | LLM scores cached by (model, brief, shortlist) hash |
| Transcript cache reused even when a different Whisper model was requested | Cache keyed by model + source |
| Audio-only uploads (accepted!) crashed every clip | Audiogram layout (background + live waveform + captions) |
| URL ingest had no limits (10 h 4K stream → full disk) | Pre-download checks: duration, size and resolution caps; playlists and live streams refused |

### Clip quality
| Problem | Fix |
|---|---|
| **"Real-time face tracking" was a single static crop** (median face). On two-person shots it framed the empty space between them | Dynamic virtual camera: 2 fps YuNet detection, sticky subject, two-shot framing, deadzone + confirmed pans, hard cuts at scene changes |
| Screen recordings/slides got a centre crop that chopped off content | Auto **fit + blurred fill** when faces are rare |
| LLM saw ~30 near-identical windows around one moment | Diverse shortlist (non-max suppression on overlap) |
| LLM transcripts truncated at 700 chars, so it judged "completeness" without seeing the ending | Full transcripts; structured JSON output (schema-guaranteed) |
| **Scoring bug**: candidates the LLM rated poorly lost to candidates it never saw (different score scales) | Tiered ranking: approved > unjudged > rejected |
| Forced 12 s sentence splits cut mid-phrase, breaking "never cut mid-sentence" | Splits at clause punctuation / longest pause; pause-based sentence breaks |
| Clips cut exactly on word timestamps (clipped first syllable) | Padding bounded by neighbouring words |
| `captions_fit` was hard-coded `True` | Width estimated per cue; overflowing cues auto-shrink; failures reported |
| QA failed legitimately static videos ("frozen") → slide decks produced zero clips | Static = warning; added real silence detection |
| Haar was preferred over YuNet; OpenCV 5 has no Haar, so this depended on install luck | YuNet first (bundled model), Haar fallback, `doctor` reports which |
| Candidate scoring was O(windows × segments) | Bisect-indexed signals: O(log n) per window |

### New capabilities in M4/M5
Animated captions (pop, fade, karaoke highlight), 4 caption styles, hook title cards, progress bar, watermark, an AI brief (prompt-driven selection), AI titles/captions/hashtags, **Restyle** (re-render without re-transcribing, ~17 s vs ~3 min in testing), live SSE views with an activity log, progressive clip delivery, upload progress, project library, publishing queue, connected accounts, per-platform caption composition, unit tests (engine 28, API 12).

## Next (M6): highest-leverage ideas, in order

1. **Live-verify publishing** with real developer apps on each platform (the code is unit-tested against mocked APIs, not yet against production endpoints).
2. **Clip editor**: drag trim handles on the transcript, edit caption words, nudge the crop. Writes the EditPlan and re-renders (the non-destructive model already supports this).
3. **Filler-word & silence removal** ("um", long pauses) with caption re-timing: the biggest perceived-quality jump.
4. **Active-speaker detection** (mouth-motion / audio-visual sync) so multi-person podcasts cut to whoever is talking.
5. **Brand kit**: fonts, colours, logo, intro/outro bumpers, saved caption presets.
6. **Analytics loop**: pull views/retention back from YouTube/TikTok/IG, then feed the winners back into scoring weights.
7. **Best-time scheduling + auto-queue**: "post the top 5 clips, one per day at each platform's peak hour".
8. **Translation / multi-language captions & dubbed audio** for reach.
9. **B-roll & emoji/keyword pop-ups** driven by the transcript.
10. **Watch folder / webhook / Zapier trigger**: drop a podcast episode in, clips get scheduled automatically.
11. GPU path (CUDA Whisper, NVENC) and cloud workers for the SaaS tier.

## Known limitations (honest list)
- Publishing adapters target the documented APIs (YouTube Data API v3, TikTok Content Posting API v2, Meta Graph `v23.0`), but have not been exercised against live accounts in this environment.
- Scheduled posts for TikTok/Instagram/Facebook need the API process running at the scheduled time (YouTube schedules server-side).
- Face tracking follows the dominant/sticky face, not the *active speaker*.
- The landing page's Pricing section describes plans (cloud rendering, teams) that do not exist yet.

## Next: smart layouts (from reference clips, 2026-11-30)

Today a clip is either one tracked crop or a split screen with a thin divider. Top podcast clips switch between several layouts as the conversation moves, with no borders. Plan:

| Layout | When the engine picks it |
|---|---|
| **Solo**: one speaker fills the frame | One person talking for a while |
| **Duo**: two people stacked, seamless (no border) or with a thin line | Back-and-forth between two people |
| **Context**: the wide shot in the top third, the active speaker below | Three or more people in the room, or a new speaker joins in |
| **Reaction**: speaker on top, the listener's reaction below | A listener laughs or reacts strongly while someone else talks |
| **Trio**: wide shot on top, two faces below | A group moment with two main voices |

Rules: switch only at a scene cut or a sentence boundary; hold each layout at least 2.5 seconds; match the zoom level between stacked panels so faces are the same size; keep captions off faces. Users choose **Borders: none / thin line / gap**, and can lock one layout per clip in the editor.

Effort: medium to large (engine planning and rendering), building on today's speaker tracking and split screen.

**Status: built** (`engine/reelforge/stages/smartlayout.py`, wired through `reframe.py` → `render.py`, `test_smartlayout.py`). Solo/duo/reaction/context/trio, auto-vary in long shots, the 2.5 s hold, border styles, and per-clip lock all work. Last refinement (2026-12-29): switches inside a long shot now snap to the nearest **sentence boundary** (the pauses between VAD speech runs, passed from `reframe` as `boundaries`), so a layout change never lands mid-phrase — the one part of the "switch only at a scene cut or a sentence boundary" rule that was still time-based.
