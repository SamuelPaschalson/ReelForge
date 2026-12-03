# RinDrow: Deployment & Anti-Bypass Plan

_Last updated 2026-11-29. Applies to the desktop app (`apps/desktop`) and the hosted server._

## The short version

The desktop app does the heavy work on the user's computer (transcribing, finding clips, rendering). Everything that decides **who may do what, and how much**, lives on our hosted server: accounts, plans, credits, publishing keys, AI keys and payments.

The previously generated desktop installer (1.0.0) is a **standalone prototype** and must not be distributed. Version 1.1 now has hosted PKCE sign-in, hosted plan and credit checks, database-backed job tickets, hosted account services and a desktop-only renderer. A private 1.1 build remains a release candidate until the production API is updated and a real sign-in, job settlement and clean Windows install are verified.

## The rule that drives everything

> Anything on the user's computer can be changed by the user.

Files, settings, the database, environment variables, even the app's own code (an Electron app can be unpacked and edited). So:

- **Never trust the desktop app to enforce limits.** It can show limits, but the server must enforce them.
- **Never ship a secret in the installer.** Assume every file in it is public.
- **Put the valuable parts on the server.** If cracking the app only unlocks what a user's own computer can already do, cracking it is pointless.

No desktop software is impossible to crack. The goal is to keep account balances, publishing authorization, payments and valuable hosted services under server control. Local video processing cannot be made tamper-proof on a computer the user owns.

## What runs where

| Part | Runs on | Why |
|---|---|---|
| Website (landing, SEO pages, pricing, legal, download page) | Hosted (Vercel or Cloudflare Pages) | Public pages; how people find and download RinDrow |
| **Account API** (sign-in, plans, credits, brand kits, admin portal) | **Hosted server** | Plans and credits must be decided where users can't edit them |
| **Database** (MySQL) | **Hosted** (managed, or on the API server) | The single source of truth for accounts and credits |
| **Publishing broker** (YouTube, TikTok and Meta logins and app secrets) | **Hosted server** | Our platform app secrets can never ship inside an installer |
| **AI** (clip review, titles, caption translation) | User's computer for desktop BYOK | Personal Anthropic or Gemini keys are encrypted in MySQL, then sent over HTTPS to that user's local API after sign-in |
| **Payments** (Stripe checkout and webhooks) | **Hosted server** | Payment confirmations must reach our server, not a user's PC |
| Update feed (installers and update files) | Hosted (GitHub Releases or Cloudflare R2) | Signed updates; old or tampered versions can be refused |
| Video processing (transcription, framing, captions, rendering) | User's computer | The expensive part; free for us when it runs locally |
| Videos and clips | User's computer | No storage or bandwidth cost for us |

## How the desktop app signs in

1. The app opens the user's **web browser** at the normal sign-in or sign-up page, carrying a PKCE challenge and state to a desktop authorization page.
2. After the user signs in, the hosted server returns a one-time code through the registered `rindrow://auth/callback` protocol handler. The app checks state and exchanges the code using its in-memory PKCE verifier.
3. The app exchanges the code for:
   - an **access token**: short-lived (15 minutes), automatically refreshed and used by the local API for hosted requests;
   - a **refresh token**: long-lived, stored with Electron `safeStorage` (Windows protects it per user), never in a plain file.
4. Log out revokes the token family. Hosted account status and plans are checked on hosted requests; suspended accounts cannot refresh or use their account.

This is the standard "OAuth for desktop apps" pattern (PKCE). The user's password never touches the desktop app.

### Production API address baked into the Windows build

The packaged app uses the public API origin `https://api.reelforge.xyz` for token exchange, refresh, revocation, account data, credit tickets, AI-key sync and brand assets. The website login and authorization screens remain on `https://rindrow.com`. The API origin is public configuration, not a credential. Keep the website's `/api` rewrite pointed at this same API deployment so browser sign-in and desktop requests reach the same account database. A development override can be supplied as `RINDROW_API_URL`; release builds must use HTTPS.

The installer only contains the desktop client and local processing runtime. Deploy `apps/api` and its MySQL schema/migrations to `api.reelforge.xyz` separately, with production secrets configured on that host. Building the installer does not deploy or update the hosted API.

## How credits are enforced: job tickets

Every video the user processes needs a **ticket** from the server first.

```
Desktop app / local API                 Hosted server
-----------                              -------------
1. "I want to process 47 min,       ->   checks: signed in? plan? enough credits?
    model=small, overlays=on"            reserves credits and stores a DB ticket
                                    <-   one-time ticket id bound to the user,
                                         project, model and overlay entitlement
2. local API marks the ticket started
3. engine processes the video on the PC
4. local API reports completion      ->   settles ticket and updates the balance
```

- **Credits only change on the server.** A user who edits their local files changes a number on their own screen, not their balance.
- **Database-backed tickets:** random ticket ids are stored server-side, bound to a user and project, and can only be started or settled by that account. Reservation is idempotent, and a ticket cannot be settled twice.
- **Plan checks:** the hosted API rejects a transcription model or Pro overlay entitlement the account does not have. Forced free-plan watermarking is off during launch.
- **Failure handling:** a reservation is returned only if processing never starts. A failed or canceled job after start consumes its reservation, preventing free retries through repeated cancellations.
- **Local compute limit:** no product can reliably stop a device owner from modifying software that runs on their own computer. Hosted balances, publishing and other server features remain authoritative; a modified local engine cannot mint credits or publish through RinDrow without hosted authorization.

### What a cracked app could still do, and why it doesn't matter

Someone could patch the app to skip the ticket check and render locally without paying. They would still get:

- **No posting.** Publishing needs the server (below).
- **No authorized hosted services** beyond their account, available credits and configured provider key.
- **No brand kits or overlays from their account,** since those are stored on the server.
- **No updates.** A patched app falls behind and stops working with the server.

What they'd have is a local video tool that runs on their own hardware and costs us nothing. That's an acceptable worst case, and why the valuable features live on the server.

## How publishing stays protected

- **Logins stay on the server:** the long-lived YouTube, TikTok and Meta logins and our app secrets never leave it.
- **One short-lived pass per post:** to post a clip, the app asks the server for a pass for that one post. The server checks the plan, the posting limits and the account's status, then returns a token valid for about an hour.
- **Uploads go straight to the platform:** the app uploads the clip directly to YouTube, TikTok or Meta, so no video passes through our server.
- **The server keeps the record:** the app reports the result (post id and link), and the server keeps the publish history and the "no double posts" check.

## What must never be in the installer

The packaging script (`apps/desktop/scripts/prepare.cjs`) already excludes `.env`. Before every release, confirm that none of these is inside `dist-desktop-v11/win-unpacked`:

| Never ship | Lives in |
|---|---|
| MySQL host, user and password | Hosted server only |
| `TOKEN_ENCRYPTION_KEY` | Hosted server only |
| Google, YouTube, TikTok and Meta client **secrets** | Hosted server (admin portal settings) |
| `ANTHROPIC_API_KEY` | Hosted server only |
| `GEMINI_API_KEY` | Hosted server only |
| Stripe secret key and webhook secret | Hosted server only |
| `ADMIN_PATH` and admin accounts | Hosted server only |

The app contains the hosted site/API address. Short-lived access tokens and one-time ticket ids are issued at runtime and are never embedded in the installer.

Users may optionally save personal Anthropic or Gemini API keys in Account settings. RinDrow encrypts these per-user keys in MySQL and transfers them over HTTPS to the local desktop API after hosted sign-in; that process passes the selected key to the engine. Keys are never written into the installer, project options, logs, command-line arguments or analytics. Desktop mode never copies the admin's managed AI key to a user's PC. AI provider charges go to the owner of the configured key; RinDrow desktop processing credits still apply.

Quick check before a release, from the repo root:

```
grep -rIl -e "MYSQL_PASSWORD" -e "TOKEN_ENCRYPTION_KEY" -e "sk_live_" -e "whsec_" -e "sk-ant-" dist-desktop-v11/win-unpacked/resources
```

It must print nothing.

## Hardening the local engine API

The desktop app runs its own API on `127.0.0.1`. Other programs on the same computer can reach that port, so:

- **No local superadmin:** desktop identity is the account signed in to the app, validated by the hosted server.
- **Per-launch secret:** the app generates a random secret each time it starts, gives it to the local API and to its own window (via `preload.cjs`), and the local API rejects any request without it. This stops other programs and web pages from driving the engine.
- **Keep it local:** keep binding to `127.0.0.1` and the free random port (already in place).
- **Keep file access desktop-only:** reading files by path is already limited to the desktop build (`localPath` in `server.js`); keep it that way.

## Connectivity

Desktop processing needs an internet connection to reserve and settle hosted credits. Video decoding, transcription and rendering run on the user's computer. Publishing, billing, account changes, brand kits and AI-key synchronization need the hosted API. There is no offline credit grace period in this release.

## Updates and old versions

- **Update feed:** use `electron-updater` with GitHub Releases or Cloudflare R2.
- **Version header:** the app sends its version on every request (`X-RinDrow-Version`).
- **Minimum version:** the server keeps a minimum supported version and answers older ones with "please update". This retires cracked or buggy old builds.
- **Code-sign every release.** Windows needs an OV or EV code-signing certificate, which also removes the "unknown publisher" warning; macOS needs Apple notarization. Updates are only installed if their signature matches.

## Hosting checklist

### Server
- **Machine:** 1 to 2 vCPU and 2 to 4 GB RAM is enough for accounts, tickets, publishing and AI calls. Video work happens on users' machines.
- **Software:** Node 20+ (or newer) and the `apps/api` code. No Python, no FFmpeg, and no video storage on the server unless cloud processing is added later.
- **HTTPS:** on our domain, e.g. `api.<domain>`.
- **Database:** managed MySQL, with automatic daily backups and a tested restore.
- **Monitoring:** uptime checks on `/api/health`, error logging, and an alert when Stripe webhooks or publishing fail.

### Environment variables (hosted server)
| Variable | Value |
|---|---|
| `PUBLIC_BASE_URL` | `https://api.<domain>` (OAuth callbacks are built from this) |
| `WEB_BASE_URL` | `https://<domain>` |
| `CORS_ORIGINS` | `https://<domain>` |
| `MYSQL_URL` (or `MYSQL_HOST`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`) | The managed database |
| `TOKEN_ENCRYPTION_KEY` | 32 random bytes; generate once, back up, never change |
| `ADMIN_PATH` | A hard-to-guess path for the admin portal |
| `SUPERADMIN_EMAIL` | Your account |
| `HOST` | `0.0.0.0` behind the HTTPS proxy |
| `DESKTOP_MODE` | **Never set on the server** |

Platform keys (Google, YouTube, TikTok, Meta), the Anthropic key and the Stripe keys are entered in the admin portal and stored encrypted in the database.

### Platform setup
- **Callback addresses:** register `https://api.<domain>/api/auth/{google,youtube,tiktok,meta}/callback` with each platform.
- **YouTube:** apply for a higher upload quota (the default allows about 6 uploads a day across all users).
- **TikTok:** pass the Content Posting API audit (until then, direct posts are private-only).
- **Meta:** App Review for publishing permissions, plus Business Verification.
- **Stripe:** point the webhook at `https://api.<domain>/api/billing/webhook`.

## Next step: the professional desktop app (1.1)

The desktop app must look and behave like a product, not the website in a window. Do this **before** the next package.

### What the user sees
1. **Open RinDrow:** a clean, branded sign-in screen. No landing page, marketing sections, pricing tables, cookie banner or guest mode.
2. **Sign up or Sign in:** opens our website's sign-in page in the browser (email or Google). New users sign up there.
3. **Back to the app:** after signing in, the browser returns through `rindrow://auth/callback`, and the app opens straight to their **Projects**.
4. **From then on:** the app stays signed in until the user logs out, and opens straight to Projects each time.

### What the app shows and hides
| Keep (the work) | Remove from the desktop app |
|---|---|
| Projects, New project, the clip editor, Publishing, Channels, Brand kit, Analytics | Landing page, SEO pages, pricing sections, FAQ, footer |
| Account card with plan and credits from **our server** | Guest mode and "try it free" flows |
| Plan & billing (opens our website in the browser to pay) | **Admin portal** link (admins use the website only) |
| Settings: account, AI key, sign out | Website-only landing, guest and admin flows |

### Bring your own Anthropic key
- **Saving the key:** Settings supports Anthropic and Gemini personal keys. They are saved **encrypted in our database** against the account, so they follow the user to another signed-in computer. The full key is not shown again.
- **With their own key:** AI features use the selected provider key from the user's local app. Provider charges go to the provider account; RinDrow processing credits still apply.
- **Without a key:** desktop AI features that require a provider key are unavailable. The app does not copy the admin's managed key onto the user's PC.
- **Removing it:** users can remove their key at any time; it's deleted from our database.

### The user's PC does the heavy work
Transcription, clip finding, face tracking, captions, sound effects, overlays and rendering stay on the user's computer. Our server handles sign-in, plans and credits, job tickets, saved brand kits, encrypted BYOK storage, payments and publishing services.

### Branding polish
- **Installer:** a RinDrow sidebar image (164×314) on the welcome and finish pages, a header image (150×57), and the RinDrow icon. This replaces the default blue graphic.
- **Window:** a branded splash screen while the engine starts; the window title is "RinDrow".
- **Small details:** "RinDrow" with the icon in the Start menu, taskbar, Add/Remove Programs and notifications; version and support links in Settings.

### Splash screen (startup)
While the engine starts (about 5 to 15 seconds), show a branded splash window instead of a blank screen:

- **Layout:** a frameless 880×520 window with rounded corners. On the left, a 3:4 image frame; on the right, the RinDrow logo, "Create · Edit · Publish", live status text ("Starting the engine…", "Loading your projects…", "Ready"), a thin progress bar, slide dots and the version.
- **Images:** the five campaign images crossfade every 2.6 seconds with a slow zoom. All are cropped to the same 3:4 frame around the person, with no cut-off text.
- **Hand-off:** the splash closes as soon as the main window is ready; if the engine fails, the splash closes and a clear error appears.
- **Also:** respect "reduce motion" in Windows settings (no zoom).

### Installer and first launch
- **Sidebar:** the purple studio portrait with the RinDrow logo on a dark fade (164×314) on the welcome and finish pages; the dark logo on white as the header (150×57).
- **Finish:** the "Run RinDrow" box stays ticked, so the first launch goes straight into the splash screen and then the sign-in screen.
- **Branded uninstaller:** the same images on the uninstall pages.

### Hiding the admin and the website parts
- **No admin role:** the signed-in desktop user is never an admin inside the app. The Admin portal link, admin routes and admin API answers don't exist in the desktop build. Admins use the website.
- **No website parts:** the desktop build hides the landing page, guest mode, cookie banner, SEO pages and marketing sections, and opens straight to Projects after sign-in.

### Security hardening for the app itself
On top of the server-side rules above (job tickets, publishing passes, no secrets in the installer):

| Protection | What it stops |
|---|---|
| **Launch secret:** a new random secret each launch, given to the app's window as an httpOnly cookie; the local engine API answers nothing without it (except its own health check) | Other programs on the PC, or web pages in a browser, driving the engine or reading projects |
| **Sandboxed window** (`sandbox: true`, context isolation, no Node in the page) | A bug in the web app reaching the computer |
| **No developer tools** in the installed app | Users poking at the app's internals from the window |
| **Navigation lock:** the window only shows our own app; every other link opens in the browser, and embedded web views are blocked | The window being turned into a browser for other sites |
| **Restricted file actions:** "open" and "show in folder" only work inside RinDrow's data folder, only for clips, subtitles and images, and only when asked by our window | The app being used to open or run arbitrary files |
| **Permission lock:** only notifications and copying to the clipboard; camera, microphone, location and the rest are always denied | Silent access to hardware or location |
| **HTTPS-only external links** | Sending users to insecure pages |
| **Electron fuses:** turn off "run as Node", Node options and the inspector flags, enable cookie encryption, only load the app from its packaged archive, check that archive's integrity. This first needs the engine started with Electron's `utilityProcess` instead of `fork()`, which relies on "run as Node" | Running modified app code, or using RinDrow's executable to run other scripts |
| **Code signing** of every file and update | Tampered installers and updates |

### Desktop rebuild progress (`feature/desktop-app-v11`)
- **Splash images:** `apps/desktop/splash/slide1.jpg` to `slide5.jpg` (720×960, about 100 KB each), plus the logo in `apps/desktop/brand/`.
- **Splash page:** `apps/desktop/splash.html` (layout, crossfade, status and progress hooks).
- **Installer images:** `apps/desktop/assets/installer-sidebar.bmp` and `installer-header.bmp`.
- **Original artwork:** moved to `apps/web/images/campaign/`, so the website no longer ships 10 MB of images it doesn't use.
- **Implemented in this rebuild:** browser-based PKCE sign-in and custom-protocol return; refresh-token storage with Electron `safeStorage`; hosted account session handoff; server-backed job reservations, plan checks and settlement; hosted BYOK/brand-kit/account service access; desktop-only sign-in and app routes; splash, launch secret, sandbox, navigation lock and constrained file IPC.
- **Still required before public distribution:** deploy this API version to the production API behind the website's `/api` route; test signup/login (including Google) and a successful, failed and canceled render against hosted MySQL; test brand assets and BYOK; verify publishing works with local clips or hide that action; install and launch the signed-off build on a clean Windows machine. App signing, updater, fuses and a true local-engine tamper barrier remain later hardening work.

### Effort
| Piece | Size of work |
|---|---|
| Splash screen and installer images | Wired; visual/package verification still needed |
| Hide admin and website parts in the desktop build | Not started |
| App security hardening | Partial: launch secret, sandbox, navigation and file IPC restrictions; fuses and release review remain |
| Electron fuses (needs the `utilityProcess` switch) | Medium |
| Sign-in through the browser with return to the app | Medium; needs the hosted server live first |
| Users' own Anthropic keys | Small to medium |
| Job tickets (credits enforced by the server) | Medium to large; the most important piece |

## Build order

| # | Step | Status |
|---|---|---|
| 1 | Desktop app bundles the engine, Python and FFmpeg and runs locally | Done (1.0.0, standalone) |
| 2 | Deploy the hosted API, database and website on our domain | Website exists; deploy this API version before public app distribution |
| **3** | **Professional desktop app (1.1):** hosted sign-in and desktop-only UI | Implemented locally; production API and clean-machine verification remain |
| 3a | Desktop sign-in through browser PKCE with tokens in `safeStorage` | Implemented locally; verify against production API |
| 3b | Anthropic and Gemini BYOK, encrypted in the hosted database | Implemented locally; verify upload, sync and render |
| 4 | Job tickets: reserve, plan-check, start and settle desktop credits | Implemented locally; verify with hosted API and MySQL |
| 5 | Remove the local Pro superadmin; add the per-launch local API secret | Local Pro removed and launch secret added; release validation remains |
| 6 | Publishing via short-lived per-post passes from the server | To do |
| 7 | AI features using a user's Anthropic or Gemini BYOK on desktop | Implemented locally; verify against production API |
| 8 | Auto-updates, minimum-version check, code signing | To do |
| 9 | Offline grace period | Not part of this release |

Steps 2 to 5 are the minimum before anyone outside the team installs the app. Step 3 is the next piece of work.

## Bypass test checklist (run before each release)

Install the release build on a clean Windows machine, then try to cheat:

- [ ] Sign out, then start a video: processing is refused with a "sign in" message.
- [ ] Edit the app's local data files to raise credits: the server balance is unchanged, and the next job is still checked against the server.

- [ ] Edit or forge a ticket: the engine refuses it.
- [ ] Reuse an old ticket: the server refuses it (already used, or expired).
- [ ] Free account: overlays and Pro models are unavailable, and the free-plan watermark appears when that admin switch is on.
- [ ] Try to post with an expired or revoked account: refused.
- [ ] Set `DESKTOP_MODE=1` before launching: no free Pro account appears (it has been removed).
- [ ] Send requests to the local engine port from another program without the launch secret: refused.
- [ ] Run the secrets check above on the installer contents: no matches.
- [ ] Block the network for 3+ days: the app asks the user to reconnect.

## Landing waitlist and desktop downloads

- The landing-page waitlist is stored in the hosted MySQL `waitlist` table. Its schema is created automatically when the API starts.
- Visitors explicitly opt in to launch emails. Staff can search and manage entries in **Admin → Waitlist**, record status and notes, open a one-person email draft, and export active addresses from CSV. Broadcast email delivery is not connected to a provider yet.
- A waitlisted person who signs up using the same email is linked to the entry and receives the Creator plan with 2,000 credits. An existing account can link by joining while signed in with that same email; the grant is applied once.
- Keep the Windows installer off the public site while it contains standalone local Pro access. After desktop browser sign-in and server-enforced credits/job tickets are ready, put the signed installer on a release or CDN host and set `VITE_DESKTOP_WINDOWS_URL` in the web build environment to its HTTPS URL.
- The Windows card stays in development mode until that URL is configured, then points to the new release artifact. Do not point it at the old standalone 1.0 package. macOS is shown as coming soon.

## Admin product analytics

- First-party page views and UI clicks are stored in MySQL `product_events`; the table is created on API startup and raw events are removed after 400 days. Events do not store visitor IP addresses or clicked text. A random first-party browser ID is used until the visitor chooses **Essential only** in Cookie settings.
- Admin → **Analytics** reports visits, unique browsers, clicks, Windows download-button clicks, account activity, project completion, publishing activity, popular pages/actions and campaign sources, with 7-day through 12-month ranges.
- Installer clicks are recorded only after a Windows release URL is configured. They measure link starts, not a completed download or installation.

## YouTube link downloads (server)

YouTube blocks many server IP addresses ("Sign in to confirm you're not a bot"). Big downloader sites get around this mainly by doing the download on the user's own device (browser extension or desktop app, using the user's home connection), plus rotating residential proxies and several extraction methods. RinDrow does the same, legitimately:

1. **Desktop app:** downloads run on the user's own PC and connection, so the server block doesn't apply. Point heavy YouTube users there.
2. **Automatic fallback chain** (engine, `stages/ingest.py` `download_strategies`): the configured YouTube player clients, then other clients (`tv,web_safari`, then `mweb,ios`), then the same through the proxy if one is set. The first method that reads the link is also used for the download. Non-blocking errors (deleted or private videos) fail straight away.
3. **Admin > Platforms & keys > YouTube link downloads:**
   - **Cookies (cookies.txt)** from a spare Google account (kept encrypted, passed to the downloader in memory only).
   - **Residential proxy** (paid service), tried only after direct methods fail.
   - **Player client** override (optional).
   - **Proof-of-origin token helper** URL (optional, recommended).
4. **Proof-of-origin token helper (bgutil):** the downloader's officially recommended fix for the bot check on servers. On the server:
   - `pip install -U bgutil-ytdlp-pot-provider` in the engine's Python (the yt-dlp plugin).
   - Run the helper service, for example with Docker: `docker run --name bgutil-provider -d -p 127.0.0.1:4416:4416 --init brainicism/bgutil-ytdlp-pot-provider` (check the project's README for the current command).
   - Put `http://127.0.0.1:4416` in the Admin field. Bind it to localhost only.
5. **Keep the downloader current:** `pip install -U yt-dlp` regularly (YouTube changes often).

Only download videos you have the rights to use; the upload screen says so. Uploading the file always works and gives the best quality.
