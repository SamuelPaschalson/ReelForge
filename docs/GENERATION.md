# RinDrow: Video Generation Plan (clipping + generation + autopilot)

_Written 2026-12-02. Branch: `feature/mirror-text-download`. Read this before starting any generation work._

## 1. Direction

RinDrow today turns long, real videos into shorts and posts them. The next stage adds **generated videos** (made from a topic, with no source footage) and **autopilot posting**, so one product does all three:

| | RinDrow today | AutoClips (benchmark) | RinDrow target |
|---|---|---|---|
| Clip real footage (podcasts, interviews, streams) | Yes | No | Yes |
| Generate faceless videos from a topic | Pilot (explainers) | Yes, 6 engines | Yes |
| Voiceover, many voices and languages | No | Yes (133 voices, 94 languages) | Yes |
| Auto-post to YouTube, TikTok, Instagram, Facebook | Yes | Yes (plus X) | Yes |
| Autopilot (topic list to a video a day) | No | Yes | Yes |
| Public API and MCP server | No | Yes | Later |

The combination is the selling point and the reason we can price above single-purpose tools. Real-footage clipping is our edge: AutoClips does not do it.

**Guardrails (non-negotiable):**
- Our own look and copy. Never copy AutoClips' design, wording, formats' names or assets.
- No copyrighted characters. Original characters only (AutoClips limits itself to public-domain ones for the same reason).
- Product UI rules still apply: no sparkle or star icons (use CpuIcon, GaugeIcon, InfoIcon), no gradient text, no em dashes in copy.
- Measure the real AI cost per video before setting any price.

## 2. Benchmark: how AutoClips works (from public pages, 2026-12-01)

Observed from www.autoclips.app, its pricing page, /api, /mcp and /llms.txt. The logged-in app and its server side were not observed, so which AI models they use is unknown.

- **Stack:** Next.js on Vercel (marketing), separate app and API origin (`app.autoclips.app`), media on BunnyCDN, Google sign-in, Stripe subscriptions plus credit top-ups, Vercel analytics, landing-page A/B variants.
- **Engines (each its own API namespace):** cinematic story videos (1 to 20 min, narration, AI visuals, music, 500+ sound effects, hook intros, captions); character explainers over background footage (50 credits); 3D animated studio with character sheets and an autopilot mode (700 credits); stickman explainers and skits; multi-scene character dramas; UGC-style video ads (reads a product page, plans the ad).
- **Shared:** timeline editor, voice cloning, publishing to YouTube, TikTok, Instagram, Facebook and X, scheduled daily automations.
- **Developer surface:** REST API with about 413 operations and OpenAPI specs, an MCP server with 60 to 80 tools for Claude, ChatGPT and others, and a large `llms.txt` manual.
- **Spending safety:** paid actions return a price preview and a one-time confirm token; REST calls need an idempotency key plus a maximum-credits value or a quote token; daily credit caps.
- **Pricing (billed yearly, monthly in brackets):** Essential $17 ($29), 5,000 credits; Pro $35 ($59), 12,000 credits; Advanced $59 ($99), 30,000 credits; Enterprise $119 ($199), 75,000 credits; Ultra $239 ($399), 165,000 credits. Plans differ by video length (1 to 20 min), formats, and connected accounts per platform. "First video free, no card."
- **Positioning:** "Grow every account on autopilot", "one prompt becomes a month of videos", no face, no camera, no editing skills, "under 5 minutes". Heavy SEO with comparison pages.

**Key lesson:** their everyday formats are fast and cheap because they are **fixed pipelines** (AI writes a structured plan, then ordinary code makes voice, images and the final video), not open-ended AI agents. Agents are only worth their cost for premium formats.

## 3. What already exists in RinDrow (reuse these)

| Capability | Where |
|---|---|
| AI provider layer: Claude and Gemini, user keys or RinDrow keys, automatic switch if one fails or has no key | `apps/api/src/user-ai.js` (`activeProvider`, `engineAiEnv`), `engine/reelforge/llm.py` (`generate_json` with fallback), `engine/reelforge/config.py` (`llm_fallback`) |
| Structured JSON from the AI (schemas) | `engine/reelforge/llm.py` (`generate_json`) |
| Word-level transcription (Whisper) | `engine/reelforge/stages/` transcribe stage |
| Captions: 10+ styles, ASS/libass, text overlays | `engine/reelforge/stages/overlay.py`, caption styles in config |
| Sound effects bank | `engine/reelforge sfx-bank`, `engine/assets/sfx` |
| FFmpeg rendering (overlays, mixes, zoompan, stacking) | `engine/reelforge/stages/render.py` |
| Clip editor (text, layout, mirror, reaction, music) | `apps/web/src/components/ClipEditor.jsx`, edit routes in `apps/api/server.js` |
| Publishing and scheduling with idempotency | `apps/api/src/publish/*`, `apps/web/src/components/ClipModal.jsx` |
| Credits, plans, admin top-ups | `apps/api/src/credits.js`, `apps/api/src/auth.js` (PLANS), Admin > Users (add or set web and desktop credits) |
| Job runner with progress lines and friendly errors | `apps/api/src/jobs.js` |
| Encrypted platform settings (admin) | `apps/api/src/settings.js`, Admin > Platforms & keys |
| Explainer pilot (agent-based generation) | section 4 |

## 4. Explainer pilot (built, not yet run end to end)

Topic, notes or an article becomes a 45 to 75 second animated explainer (motion graphics, music, sound effects, no voiceover yet), made by the open-source **video-explainer** skill (MIT) running on **Claude Managed Agents** with the user's own Anthropic key.

**Files**
- `engine/vendor/video-explainer/`: the skill, vendored unchanged at a pinned commit, with `LICENSE` and `SOURCE.txt`.
- `engine/reelforge/explainer.py`: per-key setup, session run, output collection, video sanitizing.
- `engine/reelforge/cli.py`: `python -m reelforge explainer --out-dir --topic-file --cache [--aspect --style --audience --budget --max-minutes]`.
- `apps/api/src/explainers.js`: create, list, cancel, delete, video, topic; limits; minimal child environment.
- `apps/api/server.js`: `/api/explainers` routes, `explainers` flag in `/api/workspace`.
- `apps/web/src/views/ExplainersView.jsx`: the page (example topics, folded options, stage tracker, try again).
- Admin > Platforms & keys > "Explainer videos (pilot)": `EXPLAINER_ACCESS` = `admins` (default) or `everyone`.

**How it works**
1. First run per Anthropic key: upload the skill, create an environment and an agent in the **user's own organization**; IDs cached in `data/explainer-setup.json` by key fingerprint (IDs only, no secrets). Bumping `SETUP_VERSION` or changing the skill re-creates them.
2. Each run: a session with a hard dollar budget, the request as the first message, then the engine polls events every 5 seconds and reports stages.
3. Output: the agent copies the final MP4 to `/mnt/session/outputs/explainer.mp4`; we download it (size-capped), re-encode it with FFmpeg (strips metadata, proves it is a real video, caps length and resolution) and only then serve it.

**Security model**
- User's key stays in the engine process; never sent into the sandbox, logged or stored by this feature. The engine child gets a minimal environment (no database password, encryption key or other server secret).
- Sandbox networking `limited`: package registries plus `cdn.jsdelivr.net`, `storage.googleapis.com`, `googlechromelabs.github.io`, `commons.wikimedia.org`, `upload.wikimedia.org`. Web search and fetch tools off.
- User material is fenced as data in `<material>` tags; the system prompt says it is never instructions.
- Tool calls use the `auto` permission policy; any call that pauses for a person is denied (unattended).
- Hard budget per session (user picks $2, $3 or $5; amount is sent in cents), 40-minute wall clock, Cancel interrupts the cloud session (not just our process).
- One running explainer per user, 5 per day (`EXPLAINERS_PER_DAY`), 3 site-wide (`EXPLAINERS_MAX_RUNNING`), 10 create attempts per hour; no guests; members must use their own key, staff may test with the RinDrow key.

**Status and first test**
- Tested: input rules, pilot gate, missing and rejected keys (real API call), event loop with deny-on-ask, output download, re-encode. Not tested: a real session (no key on the dev machine).
- To test: deploy the branch, restart the API, open Explainers as super admin, simple topic, $3 cap.
- **Likely first-run issues:** the sandbox may lack Node.js 22 (the renderer needs it), or Chrome may download from a host not on the allowlist. The error on the page will say what was blocked; adjust `ALLOWED_HOSTS` or `packages` in `explainer.py` and bump `SETUP_VERSION`.
- The Anthropic account needs Managed Agents (beta) access.
- Measure on the first runs: list cost per video, minutes per video, QA pass rate.

### 4.1 Explainers with Gemini (built 2026-12-02, needs Docker)

Gemini has no hosted agent service, so we run our own: `engine/reelforge/explainer_gemini.py` drives the same skill with Gemini function calling (tools: bash, read_file, view_image, write_file, edit_file, finish) inside a **fresh Docker container per video** built from `engine/sandbox/Dockerfile` (skill and its tools pre-installed).
- Container: non-root user, all capabilities dropped, no-new-privileges, 2 CPUs, 4 GB memory, 512 processes, no host folders, no secrets; deleted after the run. The Gemini key never enters it.
- Limits: 220 tool turns, wall clock (40 min), input-token cap from the spending limit (about $1.25 per million input tokens), cancel file.
- Output: only `/work/outputs/explainer.mp4`, size-checked, then re-encoded (`sanitize_video`).
- Engine choice: the user's Preferred AI (Account settings) decides; Gemini is offered only when the image exists (`docker image inspect rindrow-explainer:1`, checked once a minute). Same for RinDrow-paid (credits) runs with the admin Gemini key.
- Model: `REELFORGE_EXPLAINER_GEMINI_MODEL` (default `gemini-2.5-pro`); set the newest Gemini Pro model available to your keys.
- **Known gap:** the container has general internet egress (the renderer loads GSAP from cdn.jsdelivr.net). Next hardening step: an allow-list egress proxy (registry, jsdelivr, Wikimedia only).
- **Server setup:** install Docker, let the API's user run it (`docker` group), then from `engine/`: `docker build -t rindrow-explainer:1 -f sandbox/Dockerfile .` (about 1.5 GB). Rebuild after updating the vendored skill.
- Tested with a simulated model and container (tools, image viewing, thought signatures and call ids passed back, spending cap, cancel). Not yet run against real Gemini and Docker.

## 4b. Open-source building blocks (reviewed 2026-12-02)

Licences checked on GitHub. Re-check before shipping, and keep each project's licence notice.

| Repo | Licence | Use in RinDrow |
|---|---|---|
| [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) | Apache-2.0 | **Our standard renderer for generated videos**: HTML, CSS and seekable animation to deterministic MP4. CLI, cloud or Lambda rendering, catalog blocks (captions, charts, maps), skills for faceless series styles and remakes. Needs Node.js 22.19+ and headless Chrome, so run renders on separate workers. Already used by the explainer skill. |
| [nexu-io/openmotion](https://github.com/nexu-io/openmotion) | Apache-2.0 | Built on HyperFrames: reference video to editable branded motion graphics, 300+ Motion.md guides. Cherry-pick guides and brand-kit ideas; do not embed the whole studio (918 MB). |
| [JuneYaooo/rea-video](https://github.com/JuneYaooo/rea-video) | Apache-2.0 | Shot-by-shot video breakdown (VIDEO.md) and remake plans. Basis for a "remake this style" feature. Copy structure and style only, never the source's footage, words or likeness. Better with a video-capable model (Gemini works). |
| [Vincentwei1021/video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) | Apache-2.0 code, **built on Remotion** | Ideas only (124 shot recipes, beat sync). Remotion needs a paid company licence beyond small teams; rebuild any recipe we want on HyperFrames. |
| [hypit-ai/hypit](https://github.com/hypit-ai/hypit) | **Modified Apache** | **Do not use.** Its licence forbids multi-tenant SaaS use and commercial redistribution without a paid licence from Hypit.AI. Face-swapping viral videos also carries consent and copyright risk. |
| [yihui-dev/awesome-opus5-5-videos](https://github.com/yihui-dev/awesome-opus5-5-videos) | MIT | Prompt collection: inspiration and test prompts for our formats. No code. |
| [petergyang/video-explainer](https://github.com/petergyang/video-explainer) | MIT | Vendored in `engine/vendor/video-explainer` for the explainer pilot (section 4). |

**Effect on the plan:** everyday formats (story, faceless, kinetic-caption videos) use **AI-written scene plans that fill ready-made HyperFrames scene templates** (title cards, kinetic captions, image pan and zoom, charts, lower thirds), not an agent per video. That keeps them fast, cheap, consistent and brand-kit aware. Agent-made videos (explainer pilot) stay as the premium option. rea-video enables "remake this style"; OpenMotion's guides inform brand-kit motion.

## 4c. Build order (agreed 2026-12-02)

1. **HyperFrames** in the engine: three starter scene templates (title card, kinetic captions, image pan and zoom) and a sample render. Foundation for everything below.
2. **Voiceover:** Kokoro (open source, local, near-zero cost; confirm licence) and Gemini TTS (more voices and languages); word timings from our Whisper step.
3. **Story videos** (section 5). **Built 2026-12-18 on our FFmpeg renderer, not HyperFrames yet** (HyperFrames renders every frame in headless Chrome: heavier on servers; keep it for animated templates later): topic or own script, AI scenes (text, stock search, heading), Kokoro voice, Pexels/Pixabay shots every ~3 s, gradient cards without a key, then the normal clip renderer (captions, format, watermark, Restyle). Originally planned built on 1 and 2, with an image model (Google's via the Gemini key first; open models only after a per-model licence check).
4. **rea-video: "remake this style"** (original video with a reference's structure; never its footage, words or faces). **Built 2026-12-18 as "Break it down"** in Copy a look: shot-by-shot breakdown (time, words, role, seen, camera, on screen, why) and an original shot list for the user's topic, one vision request, no AI video generation (rea-video's remakes rely on paid video models).
5. **OpenMotion guides:** brand-kit motion in every generated video.
6. **Shotcraft-style recipes** rebuilt on HyperFrames: product promo and ad formats for a higher tier.
7. **awesome-opus5-5-videos:** ongoing test prompts and inspiration.

Right after step 3: **autopilot series** (section 6) and **movie recaps** (section 5b). Never: hypit (licence).

**Growth alongside:** creator/affiliate programme on the existing `?ref=` waitlist tracking, gifted credits for showcase creators (Admin > Users > Add), optional "made with RinDrow" watermark on free plans.

## 4d. Partner programme (tracking built 2026-12-02; rewards to decide)

**Built:** Admin > Partners. Each partner (creator, promoter, collaborator, affiliate) gets a code and a link `rindrow.com/?ref=CODE` (works on any page, including `/waitlist?ref=CODE`).
- Recorded per partner: visits (once per visitor per day), waitlist joins, sign-ups (email and Google), paid upgrades with amount, renewals with amount (Stripe `invoice.paid`, add it to the webhook events), cancellations.
- Attribution: last partner link clicked within 60 days (cookie `rf_ref`); an account keeps the partner it signed up with (`users.referred_by`). Waitlist leads who sign up later on another device are still attributed through their waitlist source.
- Guards: no self-referral (partner email), paused partners stop collecting, each Stripe event counted once.
- Files: `apps/api/src/referrals.js` (tables `partners`, `referral_events`), routes in `apps/api/server.js`, hooks in `apps/api/src/product.js` (Stripe) and the sign-up hook, UI `apps/web/src/views/AdminPartners.jsx`, link capture in `apps/web/src/App.jsx`.
- Export: "Export for payouts" (CSV of every event with amounts).

**Reward options to decide (pick one or combine):**
| Model | How it works | Good for | Watch out |
|---|---|---|---|
| Revenue share | e.g. 20 to 30% of what referred users pay, for 12 months (or lifetime) | Promoters and affiliates who bring paying users | Needs renewals tracked (done) and monthly payouts |
| Bounty per paid sign-up | Fixed amount when a referred user first pays | Simple deals with creators | Pay only after the refund window |
| Credits | RinDrow credits per sign-up or per paid user | Creators who use RinDrow themselves; costs us little | Not cash, so less motivating for big promoters |
| Tiered | Higher share after N paid users | Rewarding top partners | More admin |
| Discount for the referred user | e.g. first month cheaper with the code | Conversion boost | Needs Stripe coupons |

**Rules to set before paying anyone:** hold period (for example 30 days after payment, to cover refunds and chargebacks); claw back on refunds; minimum payout (for example $50); payout method (Stripe Connect, PayPal or bank transfer); no paid ads on our brand name; no spam or fake accounts (pause and forfeit); a short partner agreement and tax details (W-8/W-9 or local equivalent).

**How partners join:** invite-only for now. We recruit creators and promoters directly and add them in Admin > Partners (no public application page).

**Invite friends (built 2026-12-02):** every user has a personal link on the Invite friends page (sidebar and account menu), stored as a `friend` partner row owned by the user (hidden from Admin > Partners). Rewards are RinDrow credits, set in Admin > Platforms & keys > Invite friends: welcome credits for the friend (default 50), credits to the inviter when the friend first pays (default 100), optional credits per sign-up (default 0, easy to farm), and a cap of rewarded friends per inviter per 30 days (default 20). Each reward is granted once (unique event), suspended accounts get nothing, self-invites are ignored. Tested end to end against MySQL.

**Later automation:** a partner dashboard (partners see their own stats), Stripe coupons per code, Stripe Connect payouts.

## 5. Next build: story videos (fixed pipeline)

The everyday faceless format. Target: a finished 30 to 90 second vertical video in a few minutes at a predictable cost.

**Pipeline (new engine command `python -m reelforge story`)**
1. **Plan** (`generate_json`, structured output): title, hook line, 5 to 10 scenes, each with narration text, an image prompt, an on-screen keyword, a mood; plus a music mood, hashtags and a description. User material fenced as data.
2. **Voice:** text to speech per scene. Options: Gemini TTS via the Gemini key we already store (many voices and languages); a free local model (Kokoro) as fallback. Voice and language are user choices.
3. **Word timings:** run our Whisper transcription on the generated audio to get exact word times (reuses the caption pipeline, no new aligner).
4. **Visuals:** one image per scene from an image model (start with Google's image model via the Gemini key). Consistent style through a shared style prompt per video. Slow pan and zoom (`zoompan`) so stills feel alive.
5. **Sound:** background music by mood, sound effects on keywords (existing bank).
6. **Assemble:** fill HyperFrames scene templates (section 4b) with the plan, images, captions (word times from step 3), hook title and brand kit, render to MP4, then mix music ducked under the voice with FFmpeg. Fallback: our own `render.py` for a simple version.
7. **Result:** lands as a normal project with one clip, so the clip editor, downloads and publishing work unchanged.

**API and UI:** a "Create" entry (next to New project) with format cards: Story video, Explainer (pilot), later more. Story form: topic or script, voice, language, visual style, length, captions style, brand kit.

**Credits:** charge per video by length and format. Show the price before starting (see section 7).

**Build steps**
1. Voice step alone, with a test script (pick provider, measure cost and speed).
2. Image step alone (measure cost, check style consistency).
3. Plan schema and prompt; assemble a sample video and review quality.
4. Wire into jobs, projects and the UI; then credits and price preview.

## 5b. Movie recaps (format, after story videos)

A popular, monetisable niche: a film, series episode or set of clips becomes a narrated recap (one 8 to 15 minute video, or a series of Shorts). Built on the story-video pipeline (voiceover, scene plan, assembly).

**Pipeline**
1. **Input:** upload (film, episodes, trailers, clips) or a link to material the user may use.
2. **Understanding:** transcription, scene detection, and the AI works out the plot, characters and key moments.
3. **Recap script** (AI) in a chosen style: dramatic, funny, "explained", or a local voice such as a Pidgin narrator. Original writing that tells and comments on the story.
4. **Voiceover** (section 5, step 2), with the film's audio ducked under the narration.
5. **Scene matching:** short excerpts timed to each narration line, not long untouched stretches.
6. **Finish:** captions, hook title, music and sound effects, brand kit, a source credit line in the description; export as one long video or a Shorts series.
7. **Delivery:** download and edit; users post recaps themselves (RinDrow's own YouTube publishing stays out of recaps).

**Principles**
- Transformative by default: the narration and commentary lead, the footage supports them. That is what makes recaps defensible and monetisable.
- Source credits are added automatically (good practice; credits are not a licence).
- A short rights note on the recap screen: own footage, licensed, public domain, or commentary/review; claims can still happen, and disputes are for genuine fair use.
- Suggested safe sources: public-domain films, studio trailers and press material, creators' own content.
- **Not built:** features whose purpose is to stop Content ID from recognising footage (automatic flipping, cropping, pitch or speed changes aimed at the fingerprint check), and no marketing of RinDrow as a way to bypass Content ID. Existing creative tools (mirror, layouts) stay as creative tools.

## 6. Autopilot series

A series = topic list (or a theme the AI expands), format, voice and style, schedule (for example daily at 18:00 in the user's timezone), and target channels.
- A scheduler creates one generation job per slot ahead of time, then hands the result to the existing publish queue.
- Approval mode per series: post automatically, or hold for review with a notification.
- Guards: per-series and per-account daily caps, pause automatically after two failures in a row, skip if credits are short (and tell the user).
- Data: `series` table (owner, settings JSON, schedule, status), `series_runs` (slot, project id, publish job ids, status).

**Built 2026-12-29 (backend)** — `apps/api/src/genseries.js`, wired in `server.js` (`/api/gen-series` CRUD + `/runs/:id/approve`, a 60 s `genSeries.tick`), tested in `genseries.test.js` (9 tests). It mirrors the channel-clipping autopilot (`autopilot.js`): a JSON store (`data/gen-series.json`) and a tick with injected deps, so making a project and posting stay in `server.js`.
- **Format:** Story videos for now (recap needs a source film). Each slot pops the next topic, creates a `mode: story` project (tagged `seriesId`) through the same checks as the create route — plan rules, credits, **and the §7 daily cap** — then posts the finished clip to the chosen channels.
- **Approval:** `auto` posts as soon as the video is ready; `review` holds it (`run.status = "review"`) until `POST /api/gen-series/:id/runs/:runId/approve`.
- **Guards:** per-series `maxPerDay` (this is the per-series cap §7 asked for), pause after two failures in a row, pause on 402 (out of credits), one video in flight at a time; `done` once every topic has run.
- **Data:** chose a JSON store over the `series`/`series_runs` tables above, to match `autopilot.js` (the live pattern) rather than introduce a parallel persistence style.
- **Web UI (built 2026-12-30):** `apps/web/src/views/SeriesView.jsx`, routed at `/series` and linked in the sidebar (`App.jsx`, `AppShell.jsx`). Create a series (topics textarea, Story style/length/language/narrator, captions, brand kit, channels, schedule, daily cap, auto-vs-review, YouTube privacy), pause/resume, add more topics, review/approve or skip a held video, and delete. Uses the `api.js` client methods (`genSeries`, `createGenSeries`, `updateGenSeries`, `reviewGenSeries`, `deleteGenSeries`) and polls every 30 s while open.
- **Still to do:** optional theme→topics AI expansion, and timezone-aware anchor display.

## 7. Spending safety (before opening generation to everyone)

- **Price preview (built 2026-12-29):** `POST /api/quote` returns the credit breakdown plus a one-time, HMAC-signed confirm token (`apps/api/src/quote.js`, 30-min TTL, spent nonces kept in `data/quotes-used.json`). The web app fetches a quote on submit and sends the token with the job; it is verified before the job runs and spent once it is enqueued, so a double-submit can't pay twice. The balance check and the daily cap are the hard gates; the token is the confirm/anti-duplicate layer and the shape the future public REST API will reuse.
- **Daily caps (built 2026-12-29):** per user, over a rolling 24 h, enforced on every user-started paid job (create, dub, Recap Studio re-render). Admin setting `DAILY_CREDIT_CAP` (Admin > Platforms & keys > Plans; default 1500, 0 = off); staff are exempt. `dailySpent()` in `credits.js` sums the ledger; `assertDailyCap()` in `server.js` refuses a spend that would pass the cap. The per-series cap (§6) now exists too, as each generation series' `maxPerDay`.
- **Idempotency:** already used for publishing; reuse for generation requests.
- **Own-key users:** dollar budget per session (as in the explainer pilot).

## 8. Pricing approach

- **Main plans include the AI** (RinDrow pays providers, users spend credits). This is what justifies higher prices; most creators will not manage API keys.
- **Own-key option** for power users and agencies, priced lower.
- Credits per format and length, like the benchmark. Add a higher tier (for example "Studio" or "Agency") with autopilot series and more connected accounts per platform.
- Set numbers only after measuring real per-video cost (explainer pilot, then story videos), with a clear margin.

## 9. Later

- More formats on the same pipeline: character-led stories (original characters, consistent across scenes), ad-style product videos from a product page, longer videos (3 to 10 min) for higher tiers.
- Voice cloning (with consent checks).
- A timeline editor for generated videos (swap scene image, rewrite a line, change voice).
- Public API and MCP server, with the same quote, confirm and cap rules.

## 10. Deploy checklist for this branch (as of 2026-12-02)

1. Merge or deploy `feature/mirror-text-download` (website and API), restart the API (`pm2 restart rindrow-api`).
2. On the server: `pip install -U yt-dlp` in the engine's Python.
3. Admin > Platforms & keys:
   - AI: Claude and AI: Gemini keys (each backs up the other).
   - YouTube link downloads: cookies.txt from a spare Google account, and/or a residential proxy, if links show "YouTube is asking our server to prove it isn't a bot".
   - Explainer videos (pilot): leave `admins` until the first runs look good.
4. Desktop installer 1.1.0 is built locally and not in git; host it on Cloudflare R2 and set `VITE_DESKTOP_WINDOWS_URL`.
5. Test: sign in on desktop, publish a clip, run one explainer, admin credit top-up, Gemini fallback (remove the Claude key briefly and run a project).
