// Engine job queue + runner.
//
//  * bounded concurrency (MAX_CONCURRENT_JOBS, default 1): each job loads a
//    Whisper model and saturates the CPU: running 10 at once just thrashes
//  * FIFO queue with a cap (MAX_QUEUED_JOBS) so the server can't be flooded
//  * cancel kills the whole process tree (Python + its FFmpeg children)
//  * progress parsed from the engine's stdout protocol (progress.js)
//  * clips are surfaced as each one finishes (the engine rewrites the manifest
//    after every clip)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

import { config } from "./config.js";
import { DATA_DIR, ENGINE_DIR, PROJECTS_DIR, PYTHON_BIN } from "./paths.js";
import { friendly, overallPct, parseLine } from "./progress.js";
import { store } from "./store.js";
import { persistClips, persistProject } from "./db.js";
import { chargeForProject, chargeFlat, PRICING } from "./credits.js";
import { engineAiEnv, userAiConfig } from "./user-ai.js";
import { getSetting } from "./settings.js";

const STDERR_CAP = 64 * 1024;

export class QueueFull extends Error {}

// Background music: off | auto | a mood | a library track id (t_ + 12 characters).
export const MUSIC_MOODS = ["calm", "upbeat", "dramatic"];
export const MUSIC_ID_RE = /^t_[A-Za-z0-9_-]{12}$/;
export function musicChoice(v) {
  return v === "auto" || MUSIC_MOODS.includes(v) || MUSIC_ID_RE.test(v || "") ? v : "off";
}

// The AI provider was only busy (overloaded, high demand, rate limited): wait and try again by
// itself instead of failing. Waits grow: 2, 5, 10, then 20 minutes; after that it is a failure.
export const BUSY_RE = /is busy right now|high demand|overloaded|busy or unavailable|stopped answering|rate.?limit/i;
export const RETRY_WAITS_MIN = [2, 5, 10, 20];
export function busyRetry(error, autoRetries = 0, now = Date.now()) {
  if (!BUSY_RE.test(error || "") || autoRetries >= RETRY_WAITS_MIN.length) return null;
  const mins = RETRY_WAITS_MIN[autoRetries];
  return { retryAt: now + mins * 60_000, mins };
}

function engineArgs(project) {
  const { id, source, options: o } = project;
  if (project.job === "rerender") {
    const args = ["-m", "reelforge", "rerender", path.join(PROJECTS_DIR, id)];
    pushRenderOpts(args, o, project.ownerId);
    for (const c of project.rerenderClips || []) args.push("--clip", c); // one edited clip only
    return args;
  }
  if (o.mode === "story") { // no source video: the engine makes one from the story request
    const req = path.join(PROJECTS_DIR, id, "story_request.json");
    fs.mkdirSync(path.dirname(req), { recursive: true });
    // your own images and clips: full paths, only from this owner's folder
    const media = (o.story?.media || []).map((m) => ({ ...m, path: path.join(DATA_DIR, "story-media", String(project.ownerId), m.id) }))
      .filter((m) => fs.existsSync(m.path)).map((m) => ({ path: m.path, line: m.line, sound: m.sound === "off" ? "off" : "auto", kind: /\.(mp4|mov|webm)$/.test(m.id) ? "clip" : "image" }));
    fs.writeFileSync(req, JSON.stringify({ ...(o.story || {}), media }));
    const args = ["-m", "reelforge", "run", "-", "--work-dir", PROJECTS_DIR, "--project", id, "--model", o.model || "base", "--story-request", req];
    if (o.story?.language && o.story.language !== "English") {
      const codes = { Spanish: "es", French: "fr", Portuguese: "pt", Hindi: "hi", Italian: "it", Chinese: "zh" };
      if (codes[o.story.language]) args.push("--language", codes[o.story.language]);
    }
    pushRenderOpts(args, o, project.ownerId);
    return args;
  }
  const args = [
    "-m", "reelforge", "run", source.input,
    "--work-dir", PROJECTS_DIR,
    "--project", id,
    "--model", o.model,
    "--n", String(o.n),
  ];
  // Spoken-language subtitles: force the transcription language (else auto-
  // detect). Whisper transcribes directly in that language — no AI key needed.
  if (o.language) args.push("--language", o.language);
  if (o.instruction) args.push("--instruction", o.instruction);
  if (o.vocabulary) args.push("--vocabulary", o.vocabulary);
  if (o.minLen) args.push("--min", String(o.minLen));
  if (o.maxLen) args.push("--max", String(o.maxLen));
  if (o.fill) args.push("--fill");
  if (o.quality) args.push("--quality", String(o.quality));
  if (o.mode === "recap") {
    args.push("--mode", "recap", "--recap-style", o.recapStyle || "dramatic", "--recap-minutes", String(o.recapMinutes || 10));
    args.push("--recap-voice", o.recapVoice || "am_michael", o.recapSpoilers === false ? "--recap-no-spoilers" : "--recap-spoilers",
      "--recap-strength", ["strong", "commentary"].includes(o.recapStrength) ? o.recapStrength : "standard");
    if (o.recapNotes) args.push("--recap-notes", o.recapNotes);
    if (o.recapLanguage) args.push("--recap-language", o.recapLanguage);
    if (o.recapDub) args.push("--recap-dub");
  }
  if (o.mode === "parts") {
    args.push("--mode", "parts", "--part-len", String(o.partLen || 300));
    if (o.partMax) args.push("--part-max", String(o.partMax));
  }
  pushRenderOpts(args, o, project.ownerId);
  return args;
}

function pushRenderOpts(args, o, ownerId) {
  // Watermark: our logo, the owner's uploaded logo, or text (else none).
  const mode = o.watermarkMode || (o.watermark ? "text" : "none");
  const logoPath = mode === "logo" && o.watermarkLogo && /^[A-Za-z0-9_-]{10,40}\.(png|jpg|webp)$/.test(o.watermarkLogo)
    ? path.join(DATA_DIR, "logos", String(ownerId), o.watermarkLogo) : null;
  args.push("--watermark-image", mode === "reelforge" ? "reelforge" : logoPath && fs.existsSync(logoPath) ? logoPath : "none");
  args.push("--wm-position", o.watermarkPosition || "smart", "--wm-motion", o.watermarkMotion || "static");
  args.push("--wm-every", String(o.watermarkEvery || 6), "--wm-opacity", String(o.watermarkOpacity || 0.8));
  args.push(o.burnCaptions === false ? "--no-captions" : "--captions");
  args.push(o.normalizeAudio === false ? "--no-normalize" : "--normalize");
  args.push("--sfx", o.sfx || "off");
  args.push("--caption-y", o.captionY != null ? String(o.captionY) : "-1");
  args.push("--caption-anim", o.captionAnimation || "style");
  args.push("--caption-size", ["s", "l", "xl"].includes(o.captionSize) ? o.captionSize : "m");
  args.push("--aspect", o.aspect, "--caption-style", o.captionStyle, "--reframe", o.reframe || "auto");
  args.push("--layout", o.layoutLock || "auto", "--borders", o.borders || "none", o.layoutStay ? "--layout-stay" : "--layout-mix");
  args.push(o.hookTitle === false ? "--no-hook-title" : "--hook-title");
  args.push(o.progressBar ? "--progress-bar" : "--no-progress-bar");
  args.push(o.fadeOut === false ? "--no-fade" : "--fade");
  args.push(o.loopEnd ? "--loop" : "--no-loop");
  args.push(o.denoise ? "--denoise" : "--no-denoise");
  args.push(o.mirror ? "--mirror" : "--no-mirror");
  if (o.aiCaptions === false) args.push("--no-ai-captions");
  args.push(o.maxEdit ? "--max-edit" : "--no-max-edit");
  args.push(o.smartCuts ? "--smart-cuts" : "--no-smart-cuts");
  args.push(o.coldOpen ? "--cold-open" : "--no-cold-open");
  args.push(o.pace ? "--pace" : "--no-pace");
  args.push("--grade", o.grade || "none");
  if (o.mode !== "recap") args.push("--broll", ["light", "more"].includes(o.broll) ? o.broll : "off");
  args.push("--music", musicChoice(o.music));
  args.push(o.trimSilence === false ? "--no-trim" : "--trim");
  args.push("--caption-lang", o.captionLang || "original");
  args.push(o.cleanMetadata === false ? "--keep-meta" : "--clean-meta");
  args.push(o.partLabel === false ? "--no-part-label" : "--part-label");
  args.push("--watermark", mode === "text" && o.watermark ? o.watermark : "");
  if (o.brandKit && typeof o.brandKit === "object") {
    const { overlays, ...kit } = o.brandKit;
    args.push("--brand-kit", JSON.stringify(kit));
    const ov = resolveOverlays(overlays, ownerId);
    if (ov) args.push("--overlays", JSON.stringify(ov));
  }
}

// Overlay asset ids -> files of this owner (missing files are dropped).
const ASSET_RE = /^[A-Za-z0-9_-]{10,40}\.(png|jpg|webp|gif)$/;
function resolveOverlays(ov, ownerId) {
  if (!ov || typeof ov !== "object" || !ownerId) return null;
  const file = (id) => {
    if (!ASSET_RE.test(String(id || ""))) return null;
    const f = path.join(DATA_DIR, "brand-assets", String(ownerId), String(id));
    return fs.existsSync(f) ? f : null;
  };
  const stickers = (ov.stickers || []).map((s) => ({ ...s, path: file(s.asset) })).filter((s) => s.path);
  const outroPath = ov.outro ? file(ov.outro.asset) : null;
  const out = {
    nowPlaying: ov.nowPlaying?.on ? ov.nowPlaying : null,
    stickers,
    outro: outroPath ? { ...ov.outro, path: outroPath } : null,
  };
  return out.nowPlaying || stickers.length || out.outro ? out : null;
}

export function readManifestClips(id) {
  const manifestPath = path.join(PROJECTS_DIR, id, "manifest.json");
  let m;
  try {
    m = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
  } catch {
    return { clips: [], nFailed: 0, llmUsed: false };
  }
  const all = m.clips || [];
  const clips = all
    .filter((c) => c.status === "ready")
    .map((c) => ({
      id: c.id,
      title: c.title || null,
      description: c.description || null,
      hashtags: c.hashtags || [],
      transcript: c.transcript || null,
      summary: c.summary || null,
      reason: c.reason || null,
      start: c.start,
      end: c.end,
      duration: c.end != null && c.start != null ? +(c.end - c.start).toFixed(1) : null,
      score: c.score != null ? +c.score.toFixed(3) : null,
      aspect: c.aspect,
      layout: c.layout || null,
      captionStyle: c.caption_style_id || null,
      captionLang: c.caption_lang || null,
      filler: !!c.filler,
      partIndex: c.part_index ?? null,
      partTotal: c.part_total ?? null,
      warnings: c.qa?.warnings || [],
      hasThumb: !!c.thumb,
      version: fileVersion(c.path),
    }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return { clips, nFailed: all.filter((c) => c.status === "failed").length, llmUsed: !!m.llm_used };
}

// Cache-buster so the browser reloads a clip after a re-render.
function fileVersion(p) {
  try {
    return Math.round(fs.statSync(p).mtimeMs);
  } catch {
    return 0;
  }
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-child.pid, "SIGTERM"); // whole process group (detached)
    } catch {
      child.kill("SIGTERM");
    }
  }
}

// Raw engine errors -> plain language. The original text stays in errorDetail.
const FRIENDLY = [
  [/WinError 1005[34]|forcibly closed by the remote host|Connection reset by peer|Connection aborted|IncompleteRead|RemoteDisconnected/i,
    "The connection to the video site kept dropping, so the download stopped. Press Try again: it continues from where it stopped."],
  [/getaddrinfo|ConnectError|Name or service not known|Temporary failure in name resolution|Network is unreachable|timed out/i,
    "We couldn't reach the video's website. Check your internet connection and try again."],
  [/WinError (5|32)|Access is denied|being used by another process/i,
    "A file was busy for a moment. Try again and it will pick up where it stopped."],
  [/Sign in to confirm you.?re not a bot|confirm you.?re not a robot/i,
    "YouTube is asking our server to prove it isn't a bot, so this download was blocked. Upload the video file instead, or try the link again later."],
  [/Sign in to confirm your age|age-restricted|inappropriate for some users/i,
    "This video is age-restricted, so it can't be downloaded from the link. Upload the video file instead."],
  [/HTTP Error 403|private video|members-only|This video is unavailable/i,
    "This video can't be downloaded (it may be private, age-restricted or region-locked). Try another link or upload the file."],
  [/HTTP Error 404|Unsupported URL/i, "We couldn't find a video at that link. Check the link and try again."],
  [/No space left on device/i, "The server is out of storage space. Try again later."],
  [/ffmpeg render failed/i, "Rendering a clip failed. Try again, or pick a different framing."],
];
export function friendlyError(msg) {
  for (const [re, text] of FRIENDLY) if (re.test(msg)) return text;
  return msg;
}

function cleanError(stderr, code) {
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const err = [...lines].reverse().find((l) => l.startsWith("ERROR:"));
  if (err) return friendlyError(err.slice(6).trim());
  if (/ModuleNotFoundError|No module named/.test(stderr)) {
    return "The engine's Python dependencies are missing. Run `pip install -r requirements.txt` in engine/.";
  }
  if (code === null) return "The engine was stopped.";
  return lines.slice(-1)[0]?.slice(0, 300) || `The engine exited with code ${code}.`;
}

class JobRunner {
  constructor() {
    this.pending = [];
    this.running = new Map(); // id -> child
    this.canceled = new Set();
  }

  get stats() {
    return { running: this.running.size, queued: this.pending.length, concurrency: config.maxConcurrentJobs };
  }

  position(id) {
    const i = this.pending.indexOf(id);
    return i === -1 ? null : i + 1;
  }

  isActive(id) {
    return this.running.has(id) || this.pending.includes(id);
  }

  enqueue(id) {
    if (this.isActive(id)) return;
    if (this.pending.length >= config.maxQueuedJobs) {
      throw new QueueFull(`The queue is full (${config.maxQueuedJobs} jobs). Try again later.`);
    }
    this.pending.push(id);
    this.refreshQueueMessages();
    this.pump();
  }

  cancel(id) {
    const i = this.pending.indexOf(id);
    if (i !== -1) {
      this.pending.splice(i, 1);
      store.update(id, { status: "canceled", message: "Canceled", finishedAt: Date.now() }, { immediate: true });
      this.refreshQueueMessages();
      return true;
    }
    const child = this.running.get(id);
    if (this.running.has(id)) {
      this.canceled.add(id);
      if (child) killTree(child);
      return true;
    }
    return false;
  }

  shutdown() {
    this.pending = [];
    for (const child of this.running.values()) killTree(child);
  }

  refreshQueueMessages() {
    this.pending.forEach((id, i) => {
      store.update(id, { message: i === 0 && this.running.size < config.maxConcurrentJobs
        ? "Starting…" : `Queued, position ${i + 1}` });
    });
  }

  pump() {
    while (this.running.size < config.maxConcurrentJobs && this.pending.length) {
      const id = this.pending.shift();
      const project = store.get(id);
      if (project) this.start(project);
    }
    this.refreshQueueMessages();
  }

  start(project) {
    const { id } = project;
    this.running.set(id, null); // reserve worker slot while loading the owner's encrypted key
    this.startAsync(project).catch((err) => {
      this.running.delete(id);
      store.update(id, { status: "error", error: "Could not prepare the AI provider for this job.", message: "", finishedAt: Date.now() }, { immediate: true });
      store.addLog(id, `Failed to prepare job: ${err.message}`);
      this.pump();
    });
  }

  async startAsync(project) {
    const { id } = project;
    const ai = await userAiConfig(project.ownerId);
    if (this.canceled.has(id)) {
      this.canceled.delete(id);
      this.running.delete(id);
      store.update(id, { status: "canceled", message: "Canceled", finishedAt: Date.now() }, { immediate: true });
      return this.pump();
    }
    const args = engineArgs(project);
    const child = spawn(PYTHON_BIN, args, {
      cwd: ENGINE_DIR,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
        PYTHONIOENCODING: "utf-8",
        // guest trial: shorter source videos
        ...(project.options?.guestLimits ? { REELFORGE_MAX_SOURCE_S: String(60 * Math.max(5, parseInt(process.env.GUEST_MAX_MINUTES, 10) || 30)) } : {}),
        ...engineAiEnv(ai),
        REELFORGE_YTDLP_COOKIES: getSetting("YTDLP_COOKIES") || "",
        PEXELS_API_KEY: getSetting("PEXELS_API_KEY") || "",
        PIXABAY_API_KEY: getSetting("PIXABAY_API_KEY") || "",
        REELFORGE_MUSIC_DIR: path.join(DATA_DIR, "music"),
        REELFORGE_YTDLP_PROXY: getSetting("YTDLP_PROXY") || "",
        REELFORGE_YTDLP_PLAYER_CLIENT: getSetting("YTDLP_PLAYER_CLIENT") || "",
        REELFORGE_YTDLP_POT_URL: getSetting("YTDLP_POT_URL") || "",
        REELFORGE_CREATOR: project.options?.creator || "",
      },
      detached: process.platform !== "win32",
      windowsHide: true,
    });
    this.running.set(id, child);
    const state = { totalClips: null, stage: null, mode: project.options?.mode || "clips" };
    store.update(id, { status: "running", startedAt: Date.now(), message: "Starting the engine…", rerenderClips: null }, { immediate: true });
    store.addLog(id, project.job === "rerender" ? "Re-render started" : "Job started");

    const rl = readline.createInterface({ input: child.stdout });
    rl.on("line", (line) => this.onLine(id, line, state));

    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf-8");
      if (stderr.length > STDERR_CAP) stderr = stderr.slice(-STDERR_CAP);
    });

    child.on("error", (err) => {
      stderr += `\nERROR: Could not start the engine (${PYTHON_BIN}): ${err.message}`;
    });

    child.on("close", (code) => {
      this.running.delete(id);
      const wasCanceled = this.canceled.delete(id);
      const { clips, nFailed, llmUsed } = readManifestClips(id);
      const p = store.get(id);
      if (!p) return this.pump();

      if (wasCanceled) {
        store.update(id, { status: "canceled", message: "Canceled", clips, nFailed, finishedAt: Date.now() }, { immediate: true });
        store.addLog(id, "Canceled");
      } else if (code === 0) {
        for (const s of Object.keys(p.stages)) store.markStage(id, s, "done");
        const asked = p.options?.n || 0;
        const short = p.job !== "rerender" && !["parts", "recap", "story"].includes(p.options?.mode) && !state.noSpeech && !nFailed && clips.length && asked > clips.length ? ` (this video had ${clips.length} standalone moments of the ${asked} you asked for)` : "";
        const unit = p.options?.mode === "parts" ? "part" : "clip";
        const unitName = p.options?.mode === "recap" ? "recap" : p.options?.mode === "story" ? "story video" : unit;
        const quiet = state.noSpeech ? ". This video has no speech, so there were no captions or cutaways to add" : "";
        const msg = clips.length
          ? (["recap", "story"].includes(p.options?.mode) ? `Done: your ${unitName} is ready` : `Done: ${clips.length} ${unit}${clips.length === 1 ? "" : "s"} ready${short}${quiet}`)
          : `Done: no ${unit}s found`;
        store.addLog(id, msg);
        store.update(id, {
          status: "done", clips, nFailed, llmUsed, progress: 100, message: msg, finishedAt: Date.now(),
        }, { immediate: true });
        // Charge credits once per project (never on rerender, retry or make-more
        // of an already-charged project), only when it actually produced clips.
        if (process.env.DESKTOP_MODE !== "1" && !p.creditsCharged && p.job !== "rerender" && clips.length) {
          store.update(id, { creditsCharged: true });
          chargeForProject({ userId: p.ownerId, projectId: id, options: p.options })
            .then((r) => { if (r) store.addLog(id, `Used ${r.charged} credit${r.charged === 1 ? "" : "s"} · ${r.balance} left`); })
            .catch((e) => store.addLog(id, `Credit charge skipped: ${e.message}`));
        } else if (process.env.DESKTOP_MODE !== "1" && p.studioCharge && clips.length) {
          // Recap Studio: a flat charge for the re-render after edits
          store.update(id, { studioCharge: false });
          chargeFlat({ userId: p.ownerId, projectId: id, amount: PRICING.studioRender, reason: "studio" })
            .then((r) => { if (r) store.addLog(id, `Used ${r.charged} credits for your edits · ${r.balance} left`); })
            .catch((e) => store.addLog(id, `Credit charge skipped: ${e.message}`));
        }
        persistProject(p).then(() => persistClips(id, clips));
      } else {
        const error = cleanError(stderr, code);
        const later = busyRetry(error, p.autoRetries || 0);
        store.addLog(id, later ? `The AI is busy right now. Trying again by itself in ${later.mins} minutes` : `Failed: ${error}`);
        store.update(id, {
          status: "error", error, clips, nFailed, finishedAt: Date.now(),
          errorDetail: stderr.split(/\r?\n/).slice(-30).join("\n").slice(-4000),
          message: "",
          retryAt: later ? later.retryAt : null,
          autoRetries: later ? (p.autoRetries || 0) + 1 : (p.autoRetries || 0),
        }, { immediate: true });
        persistProject(p);
      }
      this.pump();
    });
  }

  onLine(id, line, state) {
    const ev = parseLine(line);
    if (!ev) return;
    const p = store.get(id);
    if (!p) return;
    if (ev.totalClips) state.totalClips = ev.totalClips;
    if (ev.token === "select" && /^no speech in this video/.test(ev.text)) state.noSpeech = true;
    // Remember the real video title (yt-dlp prints it while downloading).
    if (ev.token === "ingest" && /^downloading:/.test(ev.text) && !p.source.title) {
      p.source.title = ev.text.replace(/^downloading:\s*/, "").slice(0, 200);
    }

    store.markStage(id, ev.stage, "running");
    const patch = {};
    let stagePct = ev.stagePct;
    if (ev.stage === "render" && state.totalClips) {
      const done = (state.doneClips ||= new Set());
      if (ev.clipDone) done.add(ev.clipDone.clip);
      const inClip = ev.token === "render" && ev.clip && !done.has(ev.clip) ? parseInt(ev.text.match(/^rendering (\d+)%/)?.[1] || "0", 10) : 0;
      stagePct = Math.round((100 * done.size + inClip) / state.totalClips);
      patch.totalClips = state.totalClips;
    }
    const pct = overallPct(ev.stage, stagePct ?? 0);
    if (pct > (p.progress || 0)) patch.progress = Math.min(99, pct);

    const msg = friendly(ev, state);
    if (msg) {
      patch.message = msg;
      // Log meaningful milestones, not every percentage tick.
      // Each 25% milestone once per stage (progress can tick the same % repeatedly).
      const mark = ev.stagePct == null ? null : `${ev.stage}:${Math.floor(ev.stagePct / 25) * 25}`;
      const logged = (state.loggedMarks ||= new Set());
      if (mark == null) store.addLog(id, msg);
      else if (!logged.has(mark)) { logged.add(mark); store.addLog(id, msg); }
    }
    if (ev.clipDone) {
      const { clips, nFailed } = readManifestClips(id);
      patch.clips = clips;
      patch.nFailed = nFailed;
    }
    store.update(id, patch);
  }
}

export const jobs = new JobRunner();
