# ReelForge

Turn a long video (file or link) into ranked, face-tracked, captioned short-form clips, then publish them to YouTube, TikTok, Instagram and Facebook. Runs on your own machine.

```
apps/web  (React + Vite + Tailwind)  ──/api + SSE──▶  apps/api (Express)  ──queue──▶  engine (Python)
                                                         │
                                                         └─▶ YouTube · TikTok · Instagram · Facebook
```

## What it does

| Stage | How |
|---|---|
| **Ingest** | Upload (video or audio) or paste a link (yt-dlp; capped at 1080p, 4 h, 4 GB; playlists/live refused) |
| **Transcribe** | faster-whisper on CPU, word-level timings, real % progress |
| **Analyze** | Silero VAD speech segments + PySceneDetect scene cuts |
| **Select** | Sentence-aligned candidate windows, heuristic score (hook, completeness, density, boundaries); optional Claude scoring of a *diverse* shortlist, which also writes titles, captions and hashtags; optional "AI brief" ("find the funny bits") |
| **Reframe** | YuNet face tracking at 2 fps → virtual camera with deadzone, smooth pans, hard cuts at scene changes, two-shot framing. Falls back to *fit + blurred fill* for screen recordings; audio-only sources become audiograms with a live waveform |
| **Caption** | ASS/libass, 4 styles: **Bold pop** (animated pop-in), **Karaoke** (active-word highlight), **Clean lower**, **Boxed**. Overflow is measured and auto-shrunk |
| **Effects** | Animated hook title card, retention progress bar, watermark |
| **QA** | Playable, audio present *and audible*, duration, not black, captions fit; static video is a warning, not a failure |
| **Publish** | YouTube Shorts (resumable upload, native scheduling), TikTok (drafts or direct post), Instagram Reels, Facebook Reels. Queue with retries, scheduling, live status, and no double posts |

The web app streams everything live (Server-Sent Events): stage progress, an activity log, and clips appearing as each one finishes. **Restyle** re-renders every clip in a new aspect, caption style or framing in seconds, without re-transcribing.

## Run it

Prerequisites: **Python 3.12+**, **Node 20.12+**, **FFmpeg** (`winget install Gyan.FFmpeg` / `brew install ffmpeg` / `apt install ffmpeg`).

```bash
# 1. Engine (once)
cd engine
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-dev.txt    # bin/ instead of Scripts/ on macOS/Linux
.venv/Scripts/python -m reelforge doctor                       # checks ffmpeg, models, face detector, LLM key

# 2. API  (terminal A): http://localhost:3001
cd apps/api && npm install && npm start

# 3. Web  (terminal B): http://localhost:5173
cd apps/web && npm install && npm run dev
```

Production / single process: `cd apps/web && npm run build`, then `npm start` in `apps/api`. The API serves the built app on the same port.

### Engine CLI (no web needed)

```bash
cd engine
.venv/Scripts/python -m reelforge run video.mp4 --n 8 --aspect 9:16 --caption-style karaoke --progress-bar
.venv/Scripts/python -m reelforge run "https://youtu.be/..." --instruction "money advice" --watermark @me
.venv/Scripts/python -m reelforge rerender out/<project> --aspect 1:1 --reframe fit    # seconds, no re-transcribe
```

## Configuration

- `engine/.env.example`: Whisper model, clip lengths, effects, download limits, `ANTHROPIC_API_KEY`.
- `apps/api/.env.example`: MySQL connection, `TOKEN_ENCRYPTION_KEY`, `SUPERADMIN_EMAIL`, host/port, concurrency, upload limit.
- **Platform keys and the AI key** are best set in the app under **Admin portal → Platforms & keys** (encrypted in MySQL).

Adding an Anthropic key enables Claude (`claude-haiku-5-5`) clip scoring. Without it, the local heuristic runs alone and nothing is sent anywhere.

## Publishing setup

Each platform needs **your own developer app**. ReelForge never ships shared credentials. Set the values in `apps/api/.env`, restart the API, then open **Accounts** in the web app and click **Connect**.

| Platform | Create | Redirect URI | Caveats |
|---|---|---|---|
| YouTube | Google Cloud → enable *YouTube Data API v3* → OAuth client (Web) | `<PUBLIC_BASE_URL>/api/auth/youtube/callback` | Until Google audits your project, API uploads are **locked to private**. Default quota ≈ 6 uploads/day. |
| TikTok | developers.tiktok.com → Login Kit + Content Posting API | `…/api/auth/tiktok/callback` (**https only**: use a tunnel such as `cloudflared` and set `PUBLIC_BASE_URL`) | Unaudited apps can only direct-post as *Only me*; the default **Send to drafts** mode works for everyone |
| Instagram / Facebook | developers.facebook.com → Facebook Login + Instagram Graph API | `…/api/auth/meta/callback` | Instagram needs a *professional* account linked to a Facebook Page |

How publishing stays safe:

- **Idempotent.** A clip goes to an account at most once, unless you explicitly allow a duplicate. API requests honour `Idempotency-Key`. Every platform-side id (YouTube upload session, TikTok `publish_id`, IG container, FB video) is saved *before* the next step, and retries reconcile against it. A crash or timeout resumes; it never re-posts.
- **Resilient.** Transient errors (network, 429, 5xx) retry with exponential backoff. Permanent ones (bad token, policy rejection) fail fast with the platform's own message.
- **Scheduled.** YouTube uses its native `publishAt`. Other platforms are posted by the built-in scheduler (the API must be running at that time).
- **Secrets.** OAuth tokens are AES-256-GCM encrypted at rest (`data/accounts.json` + `data/.token.key`) and never sent to the browser.

## Accounts & security

ReelForge is multi-user. **MySQL is required** (`MYSQL_*` in `apps/api/.env`); tables are created and upgraded automatically.

- **Sign-up / login** by email + password or **Continue with Google**. The first account (or `SUPERADMIN_EMAIL`) becomes the **super admin**.
- **Roles:** super admin (everything, including platform keys) · staff (manage users) · member. **Plans** (Free / Creator / Pro) gate the transcription models.
- **Admin portal** (`#/admin`): live stats, user search, change plan / role / credits, suspend (signs the user out instantly), and **Platforms & keys**, where you paste each developer app's keys once. Users never see keys; they just click **Connect**.
- **Isolation:** every project, clip file, live update, channel and post is checked against its owner (other users' ids return 404).
- **Passwords:** scrypt with per-user salt. **Sessions:** random token in an HttpOnly, SameSite cookie; only its SHA-256 is stored, and logout, password change and suspension revoke it immediately.
- **Secrets at rest:** OAuth tokens and platform keys are AES-256-GCM encrypted. Set `TOKEN_ENCRYPTION_KEY` in production and keep it out of database backups.
- **Abuse protection:** login/signup rate limits, cross-site request (Origin) checks, SSRF guard on pasted links, upload type/size limits, per-user limit on simultaneous jobs.

## Persistence

Users, sessions, settings, connected channels and publish jobs live in MySQL. Media lives in `data/` (git-ignored): `projects/<id>/` (source, transcript, candidates, clips, `job.json`), `accounts.json`, `publish.json`, `idempotency.json`. A server restart restores history; jobs interrupted mid-run show **Retry**, which resumes from the cached transcript. MySQL (`MYSQL_*`) is an optional mirror.

## Tests

```bash
cd engine && .venv/Scripts/python -m pytest      # selection, LLM parsing, camera path, captions, filtergraphs
cd apps/api && npm test                          # auth, CSRF, rate limits, SSRF, idempotency, token crypto, publish resume/dedupe/isolation
```

## Docs

- [`docs/ROADMAP.md`](./docs/ROADMAP.md): milestones (done / next) and the audit of what was fixed
- [`docs/SPEC.md`](./docs/SPEC.md): engineering spec (pipeline, contracts, data model)
- [`docs/TOOLKIT.md`](./docs/TOOLKIT.md): evaluation of the open-source tools
