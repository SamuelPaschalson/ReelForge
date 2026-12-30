import express from "express";
import cors from "cors";
import multer from "multer";
import { nanoid } from "nanoid";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import { config, ASPECTS, CAPTION_STYLES, MODELS, REFRAME_MODES, MEDIA_EXTS, LANGUAGES, isLanguage } from "./src/config.js";
import { spawn } from "node:child_process";
import { ENGINE_DIR, REPO_ROOT } from "./src/paths.js";
import { DATA_DIR, PROJECTS_DIR, PYTHON_BIN, UPLOADS_DIR, WEB_DIST } from "./src/paths.js";
import { store, STAGES } from "./src/store.js";
import { jobs, QueueFull, musicChoice, MUSIC_MOODS, MUSIC_ID_RE } from "./src/jobs.js";
import { writeJsonAtomic } from "./src/fsutil.js";
import { PRICING, creditBreakdown, sourceSecondsOf, dailySpent } from "./src/credits.js";
import { issueQuote, verifyQuote, spendQuote, QuoteError } from "./src/quote.js";
import { initDb, q, qOne, persistProject, loadProject, deleteProjectRow, dbEnabled } from "./src/db.js";
import { rateLimiter, securityHeaders, validatePublicUrl, UrlRejected, isValidProjectId, CLIP_ID_RE } from "./src/security.js";
import {
  AuthError, GUEST_TTL, Limiter, PLANS, ROLES, actorMiddleware, clampModel, csrfGuard, endAllSessions, ensureGuest,
  tokenScope, listTokens, createToken, revokeToken,
  isGuestId, loadUser, mountAuthRoutes, purgeExpiredSessions, requireRole, requireUser, userView,
  setDesktopLocalUser,
} from "./src/auth.js";
import { getSetting, loadSettings, settingsView, updateSettings } from "./src/settings.js";
import { IdempotencyStore, IdempotencyConflict } from "./src/idempotency.js";
import { openStream, throttle } from "./src/sse.js";
import { accounts } from "./src/publish/accounts.js";
import { publisher, providersView, startOAuth, finishOAuth, providerFor, composeText, redirectUri } from "./src/publish/service.js";
import { PublishError } from "./src/publish/http.js";
import { planSeries } from "./src/publish/series.js";
import { Autopilots, AutopilotError, view as autopilotView } from "./src/autopilot.js";
import { GenSeries, GenSeriesError, view as genSeriesView } from "./src/genseries.js";
import { refreshStats, postView, freshToken } from "./src/results.js";
import { getTrends } from "./src/trends.js";
import { applyStudioEdits, studioView } from "./src/studio.js";
import { analyse as analyseResults, settingsFrom, TITLE_ANGLES } from "./src/insights.js";
import { purge as purgeMedia, retentionConfig, deadlines as retentionDeadlines } from "./src/retention.js";
import { ProductError, getKit, mountProductRoutes, mountUserProductRoutes } from "./src/product.js";
import { ExplainerError, canUse as canUseExplainers, clientInfo as explainerInfo, cancelExplainer, createExplainer, deleteExplainer, getFor as getExplainer, listFor as listExplainers, recoverExplainers, topicFor as explainerTopic, videoPath as explainerVideo, view as explainerView } from "./src/explainers.js";
import { ReferralError, myInvite, createPartner, initReferralTables, listPartners, partnerEvents, referralsCsv, trackSignup, trackVisit, trackWaitlist, updatePartner, KINDS as PARTNER_KINDS } from "./src/referrals.js";
import { requireHuman, turnstileSiteKey } from "./src/turnstile.js";
import { aiAvailable, aiKeyStatus, elevenLabsVoices, engineAiEnv, setDesktopAiConfig, updateUserAiKeys, userAiConfig } from "./src/user-ai.js";

const VERSION = "0.3.0";
const MAX_ACTIVE_PER_USER = Math.max(1, parseInt(process.env.MAX_ACTIVE_JOBS_PER_USER, 10) || 2);
// Guests can try RinDrow without an account, within limits; signing up
// keeps their projects and unlocks downloads, publishing and more projects.
const GUEST_MAX_PROJECTS = Math.max(1, parseInt(process.env.GUEST_MAX_PROJECTS, 10) || 2);
const GUEST_MAX_UPLOAD_MB = Math.max(50, parseInt(process.env.GUEST_MAX_UPLOAD_MB, 10) || 500);
const GUEST_MAX_MINUTES = Math.max(5, parseInt(process.env.GUEST_MAX_MINUTES, 10) || 30);
const guestCreateLimit = new Limiter(Math.max(1, parseInt(process.env.GUEST_PROJECTS_PER_IP_HOUR, 10) || 2), 60 * 60_000);
const app = express();
// The local desktop API is private to RinDrow's window. A new, random cookie
// value is created for every launch by Electron and never exposed to the page.
if (process.env.DESKTOP_MODE === "1") {
  const secret = process.env.DESKTOP_SECRET || "";
  if (!/^[a-f0-9]{64}$/i.test(secret)) {
    console.error("[desktop] Missing or invalid DESKTOP_SECRET; refusing to start.");
    process.exit(1);
  }
  const expected = Buffer.from(secret);
  app.use("/api", (req, res, next) => {
    if (req.path === "/health") return next();
    const match = /(?:^|;\s*)rd_launch=([a-f0-9]+)/i.exec(req.headers.cookie || "");
    const actual = Buffer.from(match?.[1] || "");
    if (actual.length === expected.length && crypto.timingSafeEqual(actual, expected)) return next();
    return res.status(403).json({ error: "Forbidden" });
  });
}
const idem = new IdempotencyStore(DATA_DIR);
const DESKTOP_API_BASE = (process.env.RINDROW_API_URL || "https://api.rindrow.com").replace(/\/$/, "");
let desktopAccessToken = null;

async function hostedDesktopRequest(pathname, body) {
  if (!desktopAccessToken) throw new AuthError(401, "Sign in to continue.", "auth_required");
  const response = await fetch(`${DESKTOP_API_BASE}${pathname}`, {
    method: "POST", headers: { Authorization: `Bearer ${desktopAccessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body || {}), signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(response.status, data.error || "The hosted account service could not complete this request.");
  return data;
}

async function hostedDesktopGet(pathname) {
  if (!desktopAccessToken) throw new AuthError(401, "Sign in to continue.", "auth_required");
  const response = await fetch(`${DESKTOP_API_BASE}${pathname}`, {
    headers: { Authorization: `Bearer ${desktopAccessToken}` }, signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(response.status, data.error || "Could not load your RinDrow account data.");
  return data;
}

const releaseDesktopTicket = (ticketId) => hostedDesktopRequest(`/api/desktop/jobs/${ticketId}/settle`, { actualSeconds: 0, success: false });
const settlingDesktopTickets = new Set();
const settlementRetries = new Map();

async function settleDesktopProject(project) {
  if (!project?.desktopTicketId || project.desktopTicketSettled || settlingDesktopTickets.has(project.id) || !["done", "error", "canceled"].includes(project.status)) return;
  settlingDesktopTickets.add(project.id);
  const success = project.status === "done" && (project.clips || []).length > 0;
  try {
    const result = await hostedDesktopRequest(`/api/desktop/jobs/${project.desktopTicketId}/settle`, {
      actualSeconds: success ? sourceSecondsOf(project.id) : 0, success,
    });
    settlementRetries.delete(project.id);
    store.update(project.id, {
      desktopTicketSettled: true,
      ...(Number.isFinite(Number(result.balance)) ? { desktopCredits: Number(result.balance) } : {}),
    }, { immediate: true });
  } catch (e) {
    const tries = (settlementRetries.get(project.id) || 0) + 1;
    settlementRetries.set(project.id, tries);
    console.warn(`[desktop] could not settle hosted usage for ${project.id}: ${e.message}`);
    if (tries < 6) {
      const timer = setTimeout(() => settleDesktopProject(store.get(project.id)), Math.min(60_000, tries * 5_000));
      timer.unref?.();
    }
  } finally {
    settlingDesktopTickets.delete(project.id);
  }
}

async function reserveDesktopRun(projectId, options, seconds = sourceSecondsOf(projectId)) {
  if (process.env.DESKTOP_MODE !== "1") return null;
  return hostedDesktopRequest("/api/desktop/jobs/reserve", {
    projectId,
    requestId: `${projectId}.${crypto.randomBytes(12).toString("hex")}`,
    seconds,
    model: options?.model || "base",
    overlays: !!options?.brandKit?.overlays,
  });
}

async function enqueueDesktopRun(projectId, ticket) {
  try {
    jobs.enqueue(projectId);
    if (ticket?.ticketId) await hostedDesktopRequest(`/api/desktop/jobs/${ticket.ticketId}/start`, {});
  } catch (e) {
    jobs.cancel(projectId);
    if (ticket?.ticketId) await releaseDesktopTicket(ticket.ticketId).catch(() => {});
    store.update(projectId, { status: "error", error: e.message, message: "", finishedAt: Date.now() }, { immediate: true });
    throw e;
  }
}

app.disable("x-powered-by");
app.set("trust proxy", "loopback");
app.use(securityHeaders);
app.use("/api", rateLimiter());
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
  credentials: true,
  exposedHeaders: ["Idempotent-Replayed"],
}));
// Stripe webhook needs the raw body (signature), so it mounts before JSON parsing.
mountProductRoutes(app, { wrap: (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next) });
app.use(express.json({ limit: "200kb" }));
app.use("/api", csrfGuard, loadUser, actorMiddleware, tokenScope);

// ---------------------------------------------------------------- helpers
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

if (process.env.DESKTOP_MODE === "1") {
  app.post("/api/desktop/session", wrap(async (req, res) => {
    const token = String(req.body?.accessToken || "");
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) throw new AuthError(401, "Please sign in again.");
    const remote = await fetch(`${DESKTOP_API_BASE}/api/desktop/me`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000),
    });
    const data = await remote.json().catch(() => ({}));
    if (!remote.ok || !data.user) throw new AuthError(401, "Your desktop session expired. Sign in again.");
    const aiResponse = await fetch(`${DESKTOP_API_BASE}/api/desktop/ai-config`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000),
    });
    const aiConfig = await aiResponse.json().catch(() => ({}));
    if (aiResponse.ok) setDesktopAiConfig(data.user.id, aiConfig);
    desktopAccessToken = token;
    setDesktopLocalUser({ ...data.user, role: "user" });
    for (const project of store.list()) if (project.ownerId === data.user.id) settleDesktopProject(project);
    res.json({ user: { ...data.user, role: "user" } });
  }));
  app.post("/api/desktop/logout", (req, res) => {
    if (req.user?.id) setDesktopAiConfig(req.user.id, null);
    desktopAccessToken = null;
    setDesktopLocalUser(null);
    res.json({ ok: true });
  });
}
const isStaff = (u) => u && (u.role === "superadmin" || u.role === "staff");
const llmConfigured = () => !!(getSetting("ANTHROPIC_API_KEY") || getSetting("GEMINI_API_KEY"));

// Spending safety (GENERATION.md §7): most credits one user may spend in any 24 h.
const DEFAULT_DAILY_CAP = 1500;
function dailyCreditCap() {
  const raw = getSetting("DAILY_CREDIT_CAP");
  if (raw == null || String(raw).trim() === "") return DEFAULT_DAILY_CAP;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_DAILY_CAP; // 0 = no cap
}
// { cap, spent, remaining }. remaining is null when the user has no limit (cap
// off, staff, or not signed in) so the UI can show "no limit" without a query.
async function dailyCapStatus(user) {
  const cap = dailyCreditCap();
  if (!user || !cap || isStaff(user)) return { cap, spent: 0, remaining: null };
  const spent = await dailySpent(user.id);
  return { cap, spent, remaining: Math.max(0, cap - spent) };
}
// Refuse a spend that would pass the user's 24 h cap. No-op for staff / no cap.
async function assertDailyCap(user, cost) {
  if (!(cost > 0)) return;
  const { cap, spent, remaining } = await dailyCapStatus(user);
  if (remaining == null) return;
  if (cost > remaining) {
    throw new HttpError(429, `This would pass your daily limit of ${cap} credits (you've used ${spent} in the last 24 hours). The limit frees up as earlier videos age out, or an admin can raise it.`);
  }
}

function parseOptions(body, plan) {
  const b = body || {};
  const boolOf = (v, d) => (v === undefined || v === "" ? d : v === true || v === "true" || v === "1" || v === 1);
  const model = MODELS.has(b.model) ? b.model : "base";
  return {
    aspect: ASPECTS.has(b.aspect) ? b.aspect : "9:16",
    captionStyle: CAPTION_STYLES.has(b.captionStyle) ? b.captionStyle : "bold_center",
    model: plan ? clampModel(model, plan) : model,
    reframe: REFRAME_MODES.has(b.reframe) ? b.reframe : "auto",
    n: Math.min(50, Math.max(1, parseInt(b.n, 10) || 8)),  // up to 50: more clips, longer render
    hookTitle: boolOf(b.hookTitle, true),
    progressBar: boolOf(b.progressBar, false),
    fadeOut: boolOf(b.fadeOut, true),
    loopEnd: boolOf(b.loopEnd, false),
    denoise: boolOf(b.denoise, false),
    mirror: boolOf(b.mirror, false),
    aiCaptions: boolOf(b.aiCaptions, true),
    maxEdit: boolOf(b.maxEdit, false),
    smartCuts: boolOf(b.smartCuts, false),
    coldOpen: boolOf(b.coldOpen, false),
    pace: boolOf(b.pace, false),
    grade: ["cinematic", "vivid", "moody", "warm"].includes(b.grade) ? b.grade : null,
    broll: ["light", "more"].includes(b.broll) ? b.broll : "off",
    music: musicChoice(b.music),
    // smart framing: which layouts (auto mixes them) and what sits between panels
    layoutLock: ["auto", "solo", "duo", "reaction", "context", "trio"].includes(b.layoutLock) ? b.layoutLock : "auto",
    borders: ["none", "line", "gap"].includes(b.borders) ? b.borders : "none",
    layoutStay: boolOf(b.layoutStay, false),   // false: prefer the layout, still switch for pace
    trimSilence: boolOf(b.trimSilence, true),
    captionLang: isLanguage(b.captionLang) ? b.captionLang : null,
    // Spoken-language for transcription (Whisper): null = auto-detect. Free.
    language: typeof b.language === "string" && /^[a-z]{2,3}$/.test(b.language) ? b.language : null,
    cleanMetadata: boolOf(b.cleanMetadata, true),
    // The name written into the file as its creator (artist/author tags).
    creator: String(b.creator || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || null,
    // Link downloads: max height fetched (smaller = faster, less disk).
    quality: ["1080", "720", "480"].includes(String(b.quality)) ? String(b.quality) : "1080",
    burnCaptions: boolOf(b.burnCaptions, true),
    normalizeAudio: boolOf(b.normalizeAudio, true),
    sfx: ["off", "subtle", "punchy"].includes(b.sfx) ? b.sfx : "off",
    // Caption placement (0 top .. 1 bottom) and animation; null = the style's own.
    captionY: b.captionY === null || b.captionY === "" || b.captionY === undefined || !Number.isFinite(Number(b.captionY))
      ? null : Math.round(Math.min(0.96, Math.max(0.04, Number(b.captionY))) * 100) / 100,
    captionAnimation: ["pop", "bounce", "flip", "fade", "karaoke", "typewriter", "none"].includes(b.captionAnimation) ? b.captionAnimation : null,
    captionSize: ["s", "l", "xl"].includes(b.captionSize) ? b.captionSize : "m",
    ...watermarkOptions(b),
    ...clipLength(b),
    ...partsOptions(b, boolOf),
    watermark: typeof b.watermark === "string" ? b.watermark.trim().slice(0, 40) || null : null,
    instruction: typeof b.instruction === "string" ? b.instruction.trim().slice(0, 500) || null : null,
    // Names/brands the speech model should spell right (comma separated).
    vocabulary: typeof b.vocabulary === "string" ? b.vocabulary.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 300) || null : null,
  };
}

// Admin switch (Settings > Free plan watermark), off by default: when on, free
// (and guest) exports always carry the RinDrow watermark and only paid plans
// (Creator/Pro) may change or remove it. Enforced server-side so the UI can't
// be bypassed.
const freeWatermarkForced = () => false; // Watermarks remain optional on every plan during launch.
// Brand overlays (now playing, stickers, outro) are a Pro feature; staff can
// always use them (to test). Enforced here so the UI can't be bypassed.
const canUseOverlays = (user) => !!user && (user.plan === "pro" || isStaff(user));
function enforcePlanOverlays(options, user) {
  if (options.brandKit?.overlays && !canUseOverlays(user)) {
    const { overlays, ...rest } = options.brandKit;
    options.brandKit = rest;
  }
  return options;
}

function enforcePlanWatermark(options, user) {
  const paid = user && (user.plan === "creator" || user.plan === "pro");
  if (!paid && freeWatermarkForced()) {
    options.watermarkMode = "reelforge";
    options.watermark = null;
    options.watermarkLogo = null;
  }
  return options;
}

// Clip length band chosen by the user (seconds). null = automatic (15-90s,
// relaxed for sparse videos). Bounds keep the engine's selection sane.
function clipLength(b) {
  const num = (v) => (v === undefined || v === null || v === "" ? null : Number(v));
  let min = num(b.minLen);
  let max = num(b.maxLen);
  if (min == null && max == null) return { minLen: null, maxLen: null };
  if (!Number.isFinite(min)) min = 5;
  if (!Number.isFinite(max)) max = 180;
  min = Math.round(Math.min(175, Math.max(5, min)));
  max = Math.round(Math.min(180, Math.max(min + 3, max)));
  return { minLen: min, maxLen: max };
}

// Watermark: none | reelforge (our logo) | text (e.g. @handle) | logo (the
// user's uploaded image), placed smart or in a corner, static or hopping.
const LOGO_ID_RE = /^[A-Za-z0-9_-]{10,40}\.(png|jpg|webp)$/;
function watermarkOptions(b) {
  const text = typeof b.watermark === "string" ? b.watermark.trim().slice(0, 40) : "";
  let mode = ["none", "reelforge", "text", "logo"].includes(b.watermarkMode) ? b.watermarkMode : text ? "text" : "none";
  const logo = typeof b.watermarkLogo === "string" && LOGO_ID_RE.test(b.watermarkLogo) ? b.watermarkLogo : null;
  if (mode === "text" && !text) mode = "none";
  if (mode === "logo" && !logo) mode = "none";
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== "" && v != null ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return {
    watermarkMode: mode,
    watermark: mode === "text" ? text : null,
    watermarkLogo: mode === "logo" ? logo : null,
    watermarkPosition: ["smart", "tl", "tr", "bl", "br"].includes(b.watermarkPosition) ? b.watermarkPosition : "smart",
    watermarkMotion: ["hop", "roam"].includes(b.watermarkMotion) ? b.watermarkMotion : "static",
    watermarkEvery: Math.round(num(b.watermarkEvery, 2, 60, 6)),
    watermarkOpacity: Math.round(num(b.watermarkOpacity, 0.1, 1, 0.8) * 100) / 100,
  };
}

// "Split into parts": the whole video as Part 1..N of about partLen seconds,
// never longer than partMax (platform cap, e.g. 600 for TikTok).
// Movie recap: one narrated recap of the whole video (see docs/GENERATION.md 5b).
export const RECAP_STYLES = ["dramatic", "funny", "explained", "fast"];
export const RECAP_VOICES = ["am_michael", "am_fenrir", "am_puck", "af_heart", "af_bella", "af_nicole", "bm_george", "bm_fable", "bf_emma"];
function recapOptions(b, boolOf) {
  if (!boolOf(b.recapRights, false)) {
    throw new HttpError(400, "Confirm you have the right to use this video (your own, licensed, public domain, or commentary and review).");
  }
  return {
    mode: "recap",
    recapStyle: RECAP_STYLES.includes(b.recapStyle) ? b.recapStyle : "dramatic",
    recapMinutes: Math.round(Math.min(20, Math.max(1, Number(b.recapMinutes) || 10))),
    recapVoice: RECAP_VOICES.includes(b.recapVoice) || /^el:[A-Za-z0-9]{8,40}$/.test(String(b.recapVoice || "")) ? b.recapVoice : "am_michael",
    recapSpoilers: boolOf(b.recapSpoilers, true),
    recapStrength: ["strong", "commentary"].includes(b.recapStrength) ? b.recapStrength : "standard",
    recapNotes: String(b.recapNotes || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 500) || null,
    // also cut the finished recap into vertical Shorts of this many seconds (a new project)
    autoShortsLen: [60, 90, 180].includes(Number(b.autoShortsLen)) ? Number(b.autoShortsLen) : null,
  };
}

// Story video: a topic (the AI writes the script) or the user's own script, voiced over stock footage.
export const STORY_STYLES = ["explainer", "story", "facts", "motivation"];
export const STORY_LANGUAGES = ["English", "Spanish", "French", "Portuguese", "Hindi", "Italian", "Chinese"];
function storyOptions(b) {
  const s = b.story && typeof b.story === "object" ? b.story : {};
  const pick = (k, flat) => (s[k] !== undefined ? s[k] : b[flat]);
  const clean = (v, n) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, n);
  const topic = clean(pick("topic", "storyTopic"), 500);
  const script = clean(pick("script", "storyScript"), 20000);
  if (!topic && !script) throw new HttpError(400, "Give a topic, or paste your script.");
  const voice = String(pick("voice", "storyVoice") || "");
  const language = STORY_LANGUAGES.includes(pick("language", "storyLanguage")) ? pick("language", "storyLanguage") : "English";
  return {
    mode: "story",
    story: {
      topic, script,
      minutes: Math.round(Math.min(10, Math.max(0.25, Number(pick("minutes", "storyMinutes")) || 1)) * 4) / 4,
      style: STORY_STYLES.includes(pick("style", "storyStyle")) ? pick("style", "storyStyle") : "explainer",
      media: storyMediaList(pick("media", "storyMedia")),
      voice: Object.values(DUB_LANGUAGES).flat().includes(voice) || /^el:[A-Za-z0-9]{8,40}$/.test(voice) ? voice : (DUB_LANGUAGES[language] || DUB_LANGUAGES.English)[0],
      language,
    },
  };
}

// Your own images and clips for a story: [{ id, line }] from POST /api/story-media.
// line = the sentence of your script it shows on (from 0), or null to place it automatically.
export const STORY_MEDIA_RE = /^[A-Za-z0-9_-]{16}\.(png|jpg|webp|mp4|mov|webm)$/;
function storyMediaList(raw) {
  let list = raw;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch { list = []; } }
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).filter((m) => m && STORY_MEDIA_RE.test(String(m.id))).map((m) => {
    const n = m.line === null || m.line === undefined || m.line === "" ? NaN : Number(m.line);
    return { id: String(m.id), line: Number.isInteger(n) && n >= 0 && n < 2000 ? n : null, sound: m.sound === "off" ? "off" : "auto" };
  });
}

function partsOptions(b, boolOf) {
  if (b.mode === "story") return storyOptions(b);
  if (b.mode === "recap") return recapOptions(b, boolOf);
  if (b.mode !== "parts") return { mode: "clips" };
  const len = Math.round(Math.min(10800, Math.max(15, Number(b.partLen) || 300)));
  const rawMax = Number(b.partMax);
  const max = Number.isFinite(rawMax) && rawMax >= len ? Math.round(Math.min(10800, rawMax)) : null;
  return { mode: "parts", partLen: len, partMax: max, partLabel: boolOf(b.partLabel, false) };
}

async function requireLlmForCaptions(options, req) {
  if (options.mode === "story") {
    if (!req.user) throw new AuthError(401, "Create a free account to make story videos.", "auth_required");
    if (options.story?.script && !options.captionLang) return; // your own script: no AI needed
    const ai = await userAiConfig(req.user.id);
    if (!aiAvailable(ai)) throw new HttpError(503, "Writing a script needs an AI key. Connect Claude or Gemini in Account settings, or paste your own script.");
    return;
  }
  if (!options.captionLang && options.mode !== "recap") return;
  if (!req.user) {
    throw new AuthError(401, options.mode === "recap" ? "Create a free account to make movie recaps." : "Create a free account to translate your captions.", "auth_required");
  }
  const ai = await userAiConfig(req.user.id);
  if (!aiAvailable(ai)) throw new HttpError(503, "Add an AI key in Account settings, or choose a provider configured by RinDrow, to use AI features.");
}

const isUserId = (u) => !!u?.id;

// Snapshot a Brand Kit into the job options (the engine gets the JSON).
async function applyBrandKit(options, ownerId, kitId) {
  let kit;
  if (process.env.DESKTOP_MODE === "1") {
    const { kits = [] } = await hostedDesktopGet("/api/brand-kits");
    kit = kits.find((item) => item.id === kitId) || null;
  } else kit = await getKit(ownerId, kitId);
  if (!kit) throw new HttpError(404, "Brand kit not found.");
  const c = kit.config || {};
  options.brandKit = c;
  options.brandKitId = kit.id;
  options.brandKitName = kit.name;
  if (c.preset) options.captionStyle = c.preset;
  // The kit's watermark (text, RinDrow or the owner's logo) wins when it has one.
  if (c.watermarkMode && c.watermarkMode !== "none") Object.assign(options, watermarkOptions(c));
  else if (c.watermark && !c.watermarkMode) Object.assign(options, { watermark: c.watermark, watermarkMode: "text" });
  if (typeof c.progressBar === "boolean") options.progressBar = c.progressBar;
  if (c.progressColor === "none") options.progressBar = false;
  if (typeof c.hookTitle === "boolean") options.hookTitle = c.hookTitle;
  return options;
}

async function syncDesktopAssets(options, ownerId) {
  if (process.env.DESKTOP_MODE !== "1") return;
  const entries = [];
  if (options.watermarkMode === "logo" && options.watermarkLogo && LOGO_ID_RE.test(options.watermarkLogo)) {
    entries.push({ id: options.watermarkLogo, route: `/api/watermark/logo/${options.watermarkLogo}`, folder: "logos", max: 2 * 1024 * 1024 });
  }
  const overlays = options.brandKit?.overlays || {};
  for (const item of [...(overlays.stickers || []), ...(overlays.outro ? [overlays.outro] : [])]) {
    const id = String(item?.asset || "");
    if (/^[A-Za-z0-9_-]{10,40}\.(png|jpg|webp|gif)$/.test(id)) {
      entries.push({ id, route: `/api/brand/assets/${id}`, folder: "brand-assets", max: 6 * 1024 * 1024 });
    }
  }
  for (const asset of entries) {
    const file = path.join(DATA_DIR, asset.folder, ownerId, asset.id);
    if (fs.existsSync(file)) continue;
    const response = await fetch(`${DESKTOP_API_BASE}${asset.route}`, {
      headers: { Authorization: `Bearer ${desktopAccessToken}` }, signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new HttpError(response.status === 404 ? 404 : 502, "A selected brand image is unavailable. Re-upload it in your Brand Kit and try again.");
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > asset.max) throw new HttpError(400, "A selected brand image exceeds the allowed file size.");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes, { flag: "wx" });
  }
}

function coverInfo(projectId, clipId) {
  const info = readJson(path.join(PROJECTS_DIR, projectId, "clips", `${clipId}.cover.json`));
  return info ? { kind: info.kind, t: info.t ?? null, url: `/api/projects/${projectId}/clips/${clipId}/cover?v=${info.at || 0}` } : null;
}

function clipView(projectId, c) {
  const base = `/api/projects/${projectId}/clips/${c.id}`;
  const v = c.version ? `?v=${c.version}` : "";
  return {
    ...c,
    videoUrl: `${base}/video${v}`,
    thumbUrl: c.hasThumb ? `${base}/thumb${v}` : null,
    downloadUrl: `${base}/download`,
    srtUrl: `${base}/srt`,
    translateUrl: `/api/projects/${projectId}/translate`,
    cover: coverInfo(projectId, c.id),
  };
}

function storageView(p) {
  const cfg = retentionConfig(getSetting);
  if (!cfg.enabled) return { sourceUntil: null, mediaUntil: null, sourceGone: !!p.sourcePurgedAt, mediaGone: !!p.mediaPurgedAt };
  const d = retentionDeadlines(p, cfg);
  return { sourceUntil: d.sourceAt, mediaUntil: d.mediaAt, sourceGone: !!p.sourcePurgedAt, mediaGone: !!p.mediaPurgedAt };
}

// Hourly: delete source videos and finished videos past their time (retention.js).
function runPurge() {
  if (process.env.DESKTOP_MODE === "1") return; // the desktop app keeps files on the user's own computer
  if (!retentionConfig(getSetting).enabled) return; // RETENTION_ENABLED=false: nothing is deleted automatically
  try {
    const pending = new Map();
    for (const j of publisher.jobs) {
      if (!["scheduled", "queued", "retrying", "uploading", "processing"].includes(j.status)) continue;
      if (!pending.has(j.projectId)) pending.set(j.projectId, new Set());
      pending.get(j.projectId).add(j.clipId);
    }
    const r = purgeMedia({
      projects: store.list(),
      pendingClips: (id) => pending.get(id) || new Set(),
      mark: (id, patch) => { store.update(id, patch, { immediate: true }); const p = store.get(id); if (p) persistProject(p); },
      cfg: retentionConfig(getSetting),
    });
    if (r.files) console.log(`[storage] cleared ${r.files} file(s), ${(r.bytes / 1e6).toFixed(0)} MB from ${r.projects} project(s)`);
  } catch (e) {
    console.warn(`[storage] purge failed: ${e.message}`);
  }
}

function projectView(p) {
  return {
    id: p.id,
    status: p.status,
    job: p.job || "run",
    source: { kind: p.source.kind, name: p.source.name, title: p.source.title || null, dubOf: p.source.dubOf || null },
    options: p.options,
    autoShorts: p.options?.autoShortsLen ? { id: p.autoShortsId || null, error: p.autoShortsError || null } : null,
    shortsReady: p.options?.mode === "recap" && p.status === "done" && !!(p.clips || [])[0]
      && fs.existsSync(path.join(PROJECTS_DIR, p.id, "clips", `${p.clips[0].id}.clean.mp4`)),
    languageVersions: p.options?.mode === "recap" && !p.source.dubOf
      ? store.list().filter((d) => d.source?.dubOf === p.id && d.ownerId === p.ownerId)
        .map((d) => ({ id: d.id, language: d.options?.recapLanguage, status: d.status }))
      : [],
    stages: STAGES.map((s) => ({ key: s, state: p.stages?.[s] || "pending" })),
    progress: p.progress ?? (p.status === "done" ? 100 : 0),
    message: p.message,
    queuePosition: jobs.position(p.id),
    totalClips: p.totalClips ?? null,
    error: p.error,
    errorDetail: p.errorDetail || null,
    interrupted: !!p.interrupted,
    retryAt: p.status === "error" && p.retryAt ? p.retryAt : null,
    nFailed: p.nFailed || 0,
    llmUsed: !!p.llmUsed,
    log: (p.log || []).slice(-60),
    createdAt: p.createdAt,
    startedAt: p.startedAt || null,
    finishedAt: p.finishedAt || null,
    storage: storageView(p),
    clips: (p.options?.mode === "parts"
      ? [...(p.clips || [])].sort((a, b) => (a.partIndex ?? 0) - (b.partIndex ?? 0))
      : p.clips || []).map((c) => clipView(p.id, c)),
  };
}

function summaryView(p) {
  const thumb = (p.clips || []).find((c) => c.hasThumb);
  return {
    id: p.id, status: p.status, name: p.source.title || p.source.name, createdAt: p.createdAt,
    nClips: (p.clips || []).length, progress: p.progress ?? 0,
    mode: ["parts", "recap"].includes(p.options?.mode) ? p.options.mode : "clips", aspect: p.options?.aspect || "9:16",
    sourceKind: p.source.kind, message: ["queued", "running"].includes(p.status) ? p.message || null : null,
    error: p.status === "error" ? p.error || null : null,
    retryAt: p.status === "error" && p.retryAt ? p.retryAt : null,
    thumbUrl: thumb ? `/api/projects/${p.id}/clips/${thumb.id}/thumb?v=${thumb.version || 0}` : null,
  };
}

// Ownership is enforced here: someone else's project is indistinguishable
// from a missing one (404, never 403, so ids can't be probed).
// The owner is the signed-in user, or the guest cookie for visitors trying it.
async function findProject(req, id) {
  if (!isValidProjectId(id)) throw new HttpError(404, "Not found");
  const p = store.get(id) || (await loadProject(id));
  if (!p) throw new HttpError(404, "Not found");
  if (!req.actorId || p.ownerId !== req.actorId) {
    throw new HttpError(404, "Not found");
  }
  return p;
}

// The source video is deleted a couple of days after a project finishes (see retention.js);
// anything that has to go back to it explains that instead of failing.
function requireSource(p) {
  if (p.sourcePurgedAt) {
    throw new HttpError(410, "The original video was cleared to keep storage lean (RinDrow keeps it for 2 days). Start a new project with the video to make more.");
  }
}

function deleteProjectFiles(p) {
  store.remove(p.id);
  deleteProjectRow(p.id);
  setTimeout(() => {
    fs.rmSync(path.join(PROJECTS_DIR, p.id), { recursive: true, force: true });
    // a language version runs on its original's file: that one isn't ours to delete
    if (p.source?.kind === "upload" && !p.source.dubOf && p.source.input?.startsWith(UPLOADS_DIR)) fs.rmSync(p.source.input, { force: true });
  }, 1500); // let a just-killed process release its file handles (Windows)
}

// ---------------------------------------------------------------- uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, `${req.projectId}${path.extname(file.originalname).toLowerCase()}`),
});
const upload = multer({
  storage,
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1, fields: 60, fieldSize: 8192 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!MEDIA_EXTS.has(ext)) return cb(new HttpError(415, `Unsupported file type "${ext || "none"}". Use MP4, MOV, MKV, WEBM, MP3, WAV or M4A.`));
    cb(null, true);
  },
});
const assignId = (req, _res, next) => {
  req.projectId = nanoid(12);
  next();
};

// ---------------------------------------------------------------- public
app.get("/api/health", (_req, res) => res.json({ ok: true, version: VERSION }));

const waitlistLimit = new Limiter(8, 60 * 60_000);
app.post("/api/waitlist", wrap(async (req, res) => {
  waitlistLimit.hit(`waitlist:${req.ip}`);
  if (!req.user) await requireHuman(req);
  const email = String(req.body?.email || "").trim().toLowerCase();
  const name = String(req.body?.name || "").trim().slice(0, 120);
  const source = String(req.body?.source || "landing").trim().slice(0, 80);
  if (req.body?.website) return res.status(202).json({ ok: true }); // honeypot
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  if (req.body?.consent !== true) throw new HttpError(400, "Please agree to receive RinDrow launch updates.");
  const now = Date.now();
  await q(`INSERT INTO waitlist (email, name, source, consent_at, created_at)
    VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE
    name = COALESCE(NULLIF(VALUES(name), ''), name), source = VALUES(source), consent_at = VALUES(consent_at),
    status = IF(status = 'unsubscribed', 'waiting', status), updated_at = VALUES(created_at)`,
  [email, name || null, source || "landing", now, now]);
  await trackWaitlist(req, email, source).catch((e) => console.warn("[referrals] waitlist:", e.message));
  // Only link an existing account after its owner has authenticated. A public
  // visitor must not be able to grant an account plan by submitting its email.
  if (req.user && req.user.email === email) {
    await q(`UPDATE users u JOIN waitlist w ON w.email = u.email
      SET u.plan = IF(w.bonus_granted_at IS NULL, 'creator', u.plan),
          u.credits = IF(w.bonus_granted_at IS NULL, GREATEST(u.credits, ?), u.credits),
          u.desktop_credits = IF(w.bonus_granted_at IS NULL, GREATEST(u.desktop_credits, ?), u.desktop_credits),
          u.updated_at = IF(w.bonus_granted_at IS NULL, ?, u.updated_at),
          w.user_id = u.id, w.bonus_granted_at = COALESCE(w.bonus_granted_at, ?),
          w.status = 'converted', w.updated_at = ?, w.updated_by = NULL
      WHERE u.email = ?`, [PLANS.creator.credits, PLANS.creator.desktopCredits, now, now, now, email]);
  }
  res.status(201).json({ ok: true, message: "You're on the list. We'll email you when RinDrow launches." });
}));

const analyticsLimit = new Limiter(120, 60_000);
const TRACKABLE_EVENTS = new Set(["page_view", "click", "download_click"]);
app.post("/api/analytics/event", wrap(async (req, res) => {
  if (process.env.DESKTOP_MODE === "1") {
    const result = await hostedDesktopRequest("/api/analytics/event", req.body || {});
    return res.status(202).json(result);
  }
  analyticsLimit.hit(`analytics:${req.ip}`);
  const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 20) : [req.body || {}];
  const visitorId = /^[0-9a-f-]{36}$/i.test(String(req.body?.visitorId || "")) ? String(req.body.visitorId) : null;
  const source = String(req.body?.source || "").replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 80) || null;
  const campaign = String(req.body?.campaign || "").replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 100) || null;
  const surface = req.body?.surface === "desktop" ? "desktop" : "web";
  const now = Date.now();
  let accepted = 0;
  for (const event of events) {
    const name = String(event?.name || "");
    const page = String(event?.path || "");
    if (!TRACKABLE_EVENTS.has(name) || !page.startsWith("/") || page.length > 255) continue;
    const label = String(event?.label || "").replace(/[^a-zA-Z0-9_.:-]/g, "").slice(0, 120) || null;
    await q(`INSERT INTO product_events (event_name, page_path, event_label, visitor_id, user_id, source, campaign, surface, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [name, page, label, visitorId, req.user?.id || null, source, campaign, surface, now]);
    accepted++;
  }
  res.status(202).json({ ok: true, accepted });
}));

if (process.env.DESKTOP_MODE === "1") {
  // Account profile, password and deletion actions always target the hosted
  // identity service. The local API never writes account credentials to disk.
  app.use("/api/auth", (req, res, next) => {
    if (req.path === "/me" && req.method === "GET" && !desktopAccessToken) return res.json({ user: null, google: false });
    if (!desktopAccessToken) return res.status(401).json({ error: "Sign in through your browser to continue.", code: "auth_required" });
    (async () => {
      const headers = { Authorization: `Bearer ${desktopAccessToken}` };
      let body;
      if (!["GET", "HEAD"].includes(req.method) && req.body !== undefined) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(req.body);
      }
      const remote = await fetch(`${DESKTOP_API_BASE}${req.originalUrl}`, { method: req.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(30_000) });
      const type = remote.headers.get("content-type");
      if (type) res.set("Content-Type", type);
      res.status(remote.status).send(Buffer.from(await remote.arrayBuffer()));
    })().catch((e) => next(new HttpError(502, "Could not reach the RinDrow account service. Check your connection and try again.")));
  });
}

// ---------------------------------------------------------------- auth
mountAuthRoutes(app, {
  wrap,
  onUserCreated: async (user, req) => {
    if (user.role === "superadmin") claimLegacyProjects(user.id);
    if (req) await trackSignup(req, user).catch((e) => console.warn("[referrals] signup:", e.message));
  },
  onSignedIn: async (user, guestId) => claimProjects(guestId, user.id),
  onUserDeleted: async (user) => {
    for (const p of store.list().filter((x) => x.ownerId === user.id)) {
      jobs.cancel(p.id);
      deleteProjectFiles(p);
    }
    accounts.forgetOwner(user.id);
    publisher.forgetOwner(user.id);
    fs.rmSync(remakesFile(user.id), { force: true }); // saved breakdowns
    fs.rmSync(laneFile(user.id), { force: true }); // niche for Trends and titles
  },
});

// Access rules. Guests (no account) may try the product: create projects,
// watch progress, preview and restyle their clips. Keeping the result
// (download, publish, channels) and everything else needs an account.
const GUEST_OK = [
  /^\/waitlist$/,
  /^\/ref\/visit$/,
  /^\/downloads\/windows$/,
  /^\/workspace$/,
  /^\/events$/,
  /^\/projects$/,
  /^\/projects\/[^/]+$/,
  /^\/projects\/[^/]+\/(cancel|retry|rerender|more|source)$/,
  /^\/projects\/[^/]+\/clips\/[^/]+\/(editor|edit)$/,
  /^\/projects\/[^/]+\/clips\/[^/]+\/(video|thumb)$/,
];
app.use("/api", (req, res, next) => {
  if (req.user) return next();
  if (process.env.DESKTOP_MODE === "1" && ["/desktop/session", "/desktop/logout", "/auth/me"].includes(req.path)) return next();
  if (/^\/auth\/[a-z]+\/callback$/.test(req.path)) return next(); // platform OAuth returns (state carries the user)
  if (GUEST_OK.some((re) => re.test(req.path))) return next();
  return requireUser(req, res, next);
});

if (process.env.DESKTOP_MODE === "1") {
  // The Windows app has no guest trial path. Account identity and usage always
  // come from the hosted API, while media and rendering stay on this machine.
  app.get("/api/auth/me", (req, res, next) => {
    if (!desktopAccessToken) return res.json({ user: null, google: false });
    fetch(`${DESKTOP_API_BASE}/api/desktop/me`, { headers: { Authorization: `Bearer ${desktopAccessToken}` }, signal: AbortSignal.timeout(12_000) })
      .then(async (remote) => {
        const data = await remote.json().catch(() => ({}));
        if (!remote.ok || !data.user) return res.json({ user: null, google: false });
        setDesktopLocalUser({ ...data.user, role: "user" });
        res.set("Cache-Control", "no-store").json({ user: { ...data.user, role: "user" }, google: false });
      }).catch(next);
  });
}

// What this visitor can do (drives the UI).
app.get("/api/workspace", wrap(async (req, res) => {
  if (process.env.DESKTOP_MODE === "1") {
    if (!desktopAccessToken || !req.user) throw new AuthError(401, "Sign in to continue.", "auth_required");
    const remote = await fetch(`${DESKTOP_API_BASE}/api/workspace`, { headers: { Authorization: `Bearer ${desktopAccessToken}` }, signal: AbortSignal.timeout(12_000) });
    const data = await remote.json().catch(() => ({}));
    if (!remote.ok) throw new HttpError(503, "Could not sync your RinDrow account. Check your connection and retry.");
    if (data.user) data.user.role = "user";
    delete data.adminPath;
    res.set("Cache-Control", "no-store");
    return res.json(data);
  }
  const staff = isStaff(req.user);
  const ai = req.user ? await aiKeyStatus(req.user.id) : { preferred: getSetting("ANTHROPIC_API_KEY") ? "anthropic" : "gemini", providers: {
    anthropic: { configured: !!getSetting("ANTHROPIC_API_KEY"), personal: false, managed: !!getSetting("ANTHROPIC_API_KEY") },
    gemini: { configured: !!getSetting("GEMINI_API_KEY"), personal: false, managed: !!getSetting("GEMINI_API_KEY") },
  } };
  res.json({
    user: req.user ? userView(req.user) : null,
    guest: !req.user,
    llm: !!ai.providers[ai.preferred]?.configured,
    ai,
    languages: LANGUAGES,
    pricing: PRICING,
    limits: {
      maxUploadMb: config.maxUploadMb,
      maxActiveJobs: req.user ? MAX_ACTIVE_PER_USER : 1,
      guestMaxProjects: GUEST_MAX_PROJECTS,
      guestTtlHours: Math.round(GUEST_TTL / 36e5),
      dailyCreditCap: dailyCreditCap(),
    },
    queue: jobs.stats,
    publishing: providersView().map((p) => (staff ? p : { ...p, setupHint: p.configured ? null : "Coming soon." })),
    freeWatermark: freeWatermarkForced(),
    turnstileSiteKey: process.env.DESKTOP_MODE === "1" ? null : turnstileSiteKey(),
    broll: !!(getSetting("PEXELS_API_KEY") || getSetting("PIXABAY_API_KEY")),
    explainers: process.env.DESKTOP_MODE !== "1" && req.user ? await explainerInfo(req.user) : false,
    // Only staff learn where the admin portal lives.
    ...(staff ? { adminPath: config.adminPath } : {}),
  });
}));

app.get("/api/account/ai-keys", requireUser, wrap(async (req, res) => {
  if (process.env.DESKTOP_MODE === "1") {
    const remote = await fetch(`${DESKTOP_API_BASE}/api/account/ai-keys`, {
      headers: { Authorization: `Bearer ${desktopAccessToken}` }, signal: AbortSignal.timeout(15_000),
    });
    const data = await remote.json().catch(() => ({}));
    if (!remote.ok) throw new HttpError(remote.status, data.error || "Could not load your AI provider settings.");
    return res.set("Cache-Control", "no-store").json(data);
  }
  res.json(await aiKeyStatus(req.user.id));
}));
// The RinDrow connector itself (no secrets inside): users run it from their AI assistant.
app.get("/api/connector/rindrow-mcp.mjs", (_req, res) => {
  res.download(path.join(REPO_ROOT, "apps", "mcp", "rindrow-mcp.mjs"), "rindrow-mcp.mjs");
});

// Personal access tokens for AI assistants (the RinDrow connector) and scripts.
app.get("/api/account/tokens", requireUser, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store").json({ tokens: await listTokens(req.user.id) });
}));
app.post("/api/account/tokens", requireUser, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store").status(201).json(await createToken(req.user.id, req.body?.name));
}));
app.delete("/api/account/tokens/:id", requireUser, wrap(async (req, res) => {
  await revokeToken(req.user.id, req.params.id);
  res.json({ tokens: await listTokens(req.user.id) });
}));

// Style Clone: copy a reference Short's look into New project settings (the user's AI looks at six frames).
const styleCloneUses = new Map(); // userId -> [timestamps]
app.post("/api/style-clone", requireUser, wrap(async (req, res) => {
  const href = await validatePublicUrl(String(req.body?.url || ""));
  const ai = await userAiConfig(req.user.id);
  if (!aiAvailable(ai)) throw new HttpError(400, "Connect an AI key in Account settings to copy a style.");
  const recent = (styleCloneUses.get(req.user.id) || []).filter((t) => Date.now() - t < 24 * 3600_000);
  if (recent.length >= 20) throw new HttpError(429, "You've copied 20 styles today. Try again tomorrow.");
  styleCloneUses.set(req.user.id, [...recent, Date.now()]);
  const work = path.join(DATA_DIR, "style-clone", crypto.randomBytes(8).toString("hex"));
  fs.mkdirSync(work, { recursive: true });
  const out = path.join(work, "style.json");
  // Full breakdown: every shot of the reference, plus an original shot list for the user's topic.
  const full = req.body?.breakdown === true;
  const topic = String(req.body?.topic || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  const extra = full ? ["--breakdown", ...(topic ? ["--topic", topic] : [])] : [];
  try {
    const result = await new Promise((resolve, reject) => {
      const child = spawn(PYTHON_BIN, ["-m", "reelforge", "style-clone", href, "--out", out, "--work", work, ...extra], {
        cwd: ENGINE_DIR, windowsHide: true,
        env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8", ...engineAiEnv(ai),
          REELFORGE_MAX_SOURCE_S: "900",
          REELFORGE_YTDLP_COOKIES: getSetting("YTDLP_COOKIES") || "", REELFORGE_YTDLP_PROXY: getSetting("YTDLP_PROXY") || "",
          REELFORGE_YTDLP_PLAYER_CLIENT: getSetting("YTDLP_PLAYER_CLIENT") || "", REELFORGE_YTDLP_POT_URL: getSetting("YTDLP_POT_URL") || "" },
      });
      let err = "";
      child.stderr.on("data", (d) => { err = (err + d.toString("utf8")).slice(-3000); });
      const timer = setTimeout(() => { child.kill(); reject(new HttpError(504, "Copying the style took too long. Try a shorter video.")); }, (full ? 8 : 5) * 60_000);
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0 && fs.existsSync(out)) return resolve(JSON.parse(fs.readFileSync(out, "utf8")));
        const line = err.split(/\r?\n/).reverse().find((l) => l.startsWith("ERROR:"));
        const msg = line && !/Traceback|request_id|\{'type'/.test(line) ? line.slice(6).trim().slice(0, 240) : "Couldn't copy the style from that video.";
        reject(new HttpError(400, msg));
      });
    });
    if (full && result?.breakdown) result.saved = saveRemake(req.user.id, { url: href, topic, result });
    res.json(result);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}));

// Saved breakdowns (Remake a style page): the last 30 per user, small JSON files.
const REMAKES_MAX = 30;
const remakesFile = (userId) => path.join(DATA_DIR, "remakes", `${String(userId).replace(/[^\w-]/g, "")}.json`);
function loadRemakes(userId) {
  try { return JSON.parse(fs.readFileSync(remakesFile(userId), "utf8")); } catch { return []; }
}
function saveRemake(userId, { url, topic, result }) {
  const item = { id: nanoid(10), url, topic: topic || "", createdAt: Date.now(), result: { ...result, saved: undefined } };
  const list = [item, ...loadRemakes(userId)].slice(0, REMAKES_MAX);
  fs.mkdirSync(path.dirname(remakesFile(userId)), { recursive: true });
  fs.writeFileSync(remakesFile(userId), JSON.stringify(list));
  return item.id;
}
app.get("/api/remakes", requireUser, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store").json(loadRemakes(req.user.id));
}));
app.delete("/api/remakes/:id", requireUser, wrap(async (req, res) => {
  const list = loadRemakes(req.user.id);
  const next = list.filter((x) => x.id !== req.params.id);
  if (next.length === list.length) throw new HttpError(404, "Not found");
  fs.writeFileSync(remakesFile(req.user.id), JSON.stringify(next));
  res.json({ ok: true });
}));

// The user's lane (niche): steers Trends and the titles "Write with AI" suggests.
const laneFile = (userId) => path.join(DATA_DIR, "lanes", `${String(userId).replace(/[^\w-]/g, "")}.json`);
const cleanText = (v, max) => String(v || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
function loadLane(userId) {
  if (!userId) return { lane: "", keywords: "", region: "" };
  try {
    const j = JSON.parse(fs.readFileSync(laneFile(userId), "utf8"));
    return { lane: cleanText(j.lane, 60), keywords: cleanText(j.keywords, 120), region: /^[A-Z]{2}$/.test(j.region) ? j.region : "" };
  } catch { return { lane: "", keywords: "", region: "" }; }
}
app.get("/api/lane", requireUser, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store").json(loadLane(req.user.id));
}));
app.put("/api/lane", requireUser, wrap(async (req, res) => {
  const region = String(req.body?.region || "").toUpperCase();
  const next = { lane: cleanText(req.body?.lane, 60), keywords: cleanText(req.body?.keywords, 120), region: /^[A-Z]{2}$/.test(region) ? region : "" };
  fs.mkdirSync(path.dirname(laneFile(req.user.id)), { recursive: true });
  writeJsonAtomic(laneFile(req.user.id), next);
  res.json(next);
}));

// Trend radar: what's getting views this week in the user's lane (or overall with ?all=1).
const trendsLimit = new Limiter(60, 60 * 60_000);
app.get("/api/trends", requireUser, wrap(async (req, res) => {
  trendsLimit.hit(`trends:${req.user.id}`);
  const lane = loadLane(req.user.id);
  const want = req.query.all === "1" ? { region: lane.region } : lane;
  const key = getSetting("YOUTUBE_API_KEY");
  let auth = key ? { key } : {};
  if (!key) {
    const yt = accounts.list(req.user.id).find((a) => a.platform === "youtube" && a.status === "ok");
    if (yt) {
      try { const tok = await freshToken(accounts.get(yt.id)); if (tok?.access_token) auth = { token: tok.access_token }; } catch { /* reconnect needed */ }
    }
  }
  try {
    const r = await getTrends(want, auth);
    res.set("Cache-Control", "no-store").json({ ...r, lane, all: req.query.all === "1" });
  } catch (e) {
    throw new HttpError(e.status === 503 ? 503 : 502, e.message);
  }
}));

// "Play sample" for the free narrators: spoken once by the local voice model (no AI cost),
// then served from disk. ElevenLabs voices carry their own preview link.
const SAMPLE_LINES = {
  English: "They thought the house was empty. They were wrong. And what happened next changed everything.",
  Spanish: "Creían que la casa estaba vacía. Se equivocaban. Y lo que pasó después lo cambió todo.",
  French: "Ils pensaient que la maison était vide. Ils avaient tort. Et ce qui s'est passé ensuite a tout changé.",
  Portuguese: "Eles achavam que a casa estava vazia. Estavam enganados. E o que aconteceu depois mudou tudo.",
  Hindi: "उन्हें लगा कि घर खाली है। वे गलत थे। और आगे जो हुआ, उसने सब कुछ बदल दिया।",
  Italian: "Pensavano che la casa fosse vuota. Si sbagliavano. E quello che è successo dopo ha cambiato tutto.",
  Chinese: "他们以为房子是空的。他们错了。接下来发生的事改变了一切。",
};
// ---------------------------------------------------------------- background music
// RinDrow's own tracks per mood (made by code: nobody can claim them) plus the admin's library
// in DATA_DIR/music (index.json + files), for tracks the admin has the rights to.
const MUSIC_DIR = path.join(DATA_DIR, "music");
const MUSIC_INDEX = path.join(MUSIC_DIR, "index.json");
const MUSIC_EXT = { "audio/mpeg": ".mp3", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/wave": ".wav", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/ogg": ".ogg" };
const musicLibrary = () => (readJson(MUSIC_INDEX) || []).filter((t) => t && MUSIC_ID_RE.test(t.id) && /^[A-Za-z0-9_-]+\.(mp3|wav|m4a|ogg)$/.test(t.file || ""));
const musicView = (t) => ({ id: t.id, title: t.title, mood: t.mood, credit: t.credit || null });
app.get("/api/music", wrap(async (_req, res) => {
  res.set("Cache-Control", "no-store").json({ moods: MUSIC_MOODS, tracks: musicLibrary().map(musicView) });
}));
const musicBeds = new Map(); // mood -> Promise while it's being made
app.get("/api/music/:id/preview", wrap(async (req, res) => {
  const id = String(req.params.id || "");
  if (MUSIC_MOODS.includes(id)) {
    const dir = path.join(PROJECTS_DIR, "_music"); // the same file the engine uses for renders
    const file = path.join(dir, `bed_${id}.wav`);
    if (!fs.existsSync(file)) {
      if (!musicBeds.has(id)) {
        fs.mkdirSync(dir, { recursive: true });
        const tmp = path.join(dir, `bed_${id}.${crypto.randomBytes(4).toString("hex")}.part.wav`);
        musicBeds.set(id, runEngine(["music-bed", "--mood", id, "--out", tmp], 120_000, null, "We couldn't play this track right now. Try again.")
          .then(() => { if (!fs.existsSync(file)) fs.renameSync(tmp, file); })
          .finally(() => { musicBeds.delete(id); fs.rmSync(tmp, { force: true }); }));
      }
      await musicBeds.get(id);
    }
    return res.set("Cache-Control", "public, max-age=86400").type("audio/wav").sendFile(file);
  }
  const t = musicLibrary().find((x) => x.id === id);
  if (!t) throw new HttpError(404, "Unknown track.");
  res.set("Cache-Control", "public, max-age=86400").sendFile(path.join(MUSIC_DIR, t.file));
}));
const musicUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 6, fieldSize: 400 } });
app.post("/api/admin/music", requireRole("superadmin"), (req, res, next) => musicUpload.single("file")(req, res, (err) => {
  if (err) return next(new HttpError(400, err.code === "LIMIT_FILE_SIZE" ? "Tracks can be up to 20 MB." : "Upload failed."));
  next();
}), wrap(async (req, res) => {
  if (!req.file) throw new HttpError(400, "Choose an audio file.");
  const b = req.file.buffer;
  // the type comes from the bytes, not the name: MP3 (ID3 or frame sync), WAV, M4A (ftyp), OGG
  const kind = b.slice(0, 3).toString("latin1") === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) ? ".mp3"
    : b.slice(0, 4).toString("latin1") === "RIFF" && b.slice(8, 12).toString("latin1") === "WAVE" ? ".wav"
      : b.slice(4, 8).toString("latin1") === "ftyp" ? ".m4a"
        : b.slice(0, 4).toString("latin1") === "OggS" ? ".ogg" : null;
  if (!kind) throw new HttpError(400, "That isn't an MP3, WAV, M4A or OGG file.");
  const title = String(req.body?.title || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 60);
  if (!title) throw new HttpError(400, "Give the track a title.");
  const mood = MUSIC_MOODS.includes(req.body?.mood) ? req.body.mood : "calm";
  const credit = String(req.body?.credit || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 120) || null;
  const list = musicLibrary();
  if (list.length >= 200) throw new HttpError(409, "The library is full (200 tracks). Remove some first.");
  const id = `t_${crypto.randomBytes(9).toString("base64url").slice(0, 12)}`;
  fs.mkdirSync(MUSIC_DIR, { recursive: true });
  fs.writeFileSync(path.join(MUSIC_DIR, `${id}${kind}`), b);
  writeJsonAtomic(MUSIC_INDEX, [...list, { id, file: `${id}${kind}`, title, mood, credit, addedAt: Date.now() }]);
  res.json({ track: musicView({ id, title, mood, credit }) });
}));
app.delete("/api/admin/music/:id", requireRole("superadmin"), wrap(async (req, res) => {
  const list = musicLibrary();
  const t = list.find((x) => x.id === req.params.id);
  if (!t) throw new HttpError(404, "Unknown track.");
  writeJsonAtomic(MUSIC_INDEX, list.filter((x) => x.id !== t.id));
  fs.rmSync(path.join(MUSIC_DIR, t.file), { force: true });
  res.json({ ok: true });
}));

const voiceSamples = new Map(); // voice -> Promise while it's being made
app.get("/api/voices/:voice/sample", wrap(async (req, res) => {
  const voice = String(req.params.voice || "");
  const language = Object.keys(DUB_LANGUAGES).find((l) => DUB_LANGUAGES[l].includes(voice));
  if (!language) throw new HttpError(404, "Unknown voice.");
  const dir = path.join(DATA_DIR, "voice-samples");
  const file = path.join(dir, `${voice}.wav`);
  if (!fs.existsSync(file)) {
    if (!voiceSamples.has(voice)) {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = path.join(dir, `${voice}.${crypto.randomBytes(4).toString("hex")}.part.wav`);
      voiceSamples.set(voice, runEngine(["voice", "--out", tmp, "--text", SAMPLE_LINES[language], "--voice", voice], 180_000, null,
        "We couldn't play this voice right now. Try again.")
        .then(() => fs.renameSync(tmp, file))
        .finally(() => { voiceSamples.delete(voice); fs.rmSync(tmp, { force: true }); }));
    }
    await voiceSamples.get(voice);
  }
  res.set("Cache-Control", "public, max-age=604800").type("audio/wav").sendFile(file);
}));

// Narrator voices from the user's own ElevenLabs account (empty when no key is saved).
app.get("/api/account/voices", requireUser, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store").json({ voices: await elevenLabsVoices(await userAiConfig(req.user.id)) });
}));
app.put("/api/account/ai-keys", requireUser, wrap(async (req, res) => {
  if (process.env.DESKTOP_MODE === "1") {
    const remote = await fetch(`${DESKTOP_API_BASE}/api/account/ai-keys`, {
      method: "PUT", headers: { Authorization: `Bearer ${desktopAccessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(req.body || {}), signal: AbortSignal.timeout(20_000),
    });
    const data = await remote.json().catch(() => ({}));
    if (!remote.ok) throw new HttpError(remote.status, data.error || "Could not save your AI provider settings.");
    const keys = await hostedDesktopGet("/api/desktop/ai-config").catch(() => null);
    if (keys) setDesktopAiConfig(req.user.id, keys);
    return res.json(data);
  }
  res.json(await updateUserAiKeys(req.user.id, req.body));
}));

if (process.env.DESKTOP_MODE === "1") {
  app.use("/api", (req, res, next) => {
    if (!desktopAccessToken || !req.user) return next();
    const p = req.path;
    const proxy = p.startsWith("/brand-kits") || p.startsWith("/analytics") || p.startsWith("/billing") ||
      p === "/accounts" || p.startsWith("/accounts/") || p === "/publish" || p.startsWith("/publish/") ||
      p === "/account/ai-keys" || p.startsWith("/account/tokens") || p === "/analytics/event" || p.startsWith("/watermark/logo") || p.startsWith("/brand/assets") ||
      (p === "/auth/me" && req.method !== "GET") ||
      (p.startsWith("/auth/") && !["/auth/me", "/auth/config"].includes(p));
    if (!proxy) return next();
    (async () => {
      const headers = { Authorization: `Bearer ${desktopAccessToken}` };
      let body;
      if (!["GET", "HEAD"].includes(req.method) && req.body !== undefined) {
        headers["Content-Type"] = req.get("content-type")?.split(";")[0] || "application/json";
        body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
      }
      const remote = await fetch(`${DESKTOP_API_BASE}${req.originalUrl}`, { method: req.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(60_000) });
      if (remote.ok && req.method === "PUT" && p === "/account/ai-keys") {
        const keysResponse = await fetch(`${DESKTOP_API_BASE}/api/desktop/ai-config`, {
          headers: { Authorization: `Bearer ${desktopAccessToken}` }, signal: AbortSignal.timeout(12_000),
        });
        if (keysResponse.ok) setDesktopAiConfig(req.user.id, await keysResponse.json().catch(() => null));
      }
      const type = remote.headers.get("content-type");
      const location = remote.headers.get("location");
      if (type) res.set("Content-Type", type);
      if (location) res.set("Location", location);
      res.status(remote.status);
      if ([301, 302, 303, 307, 308].includes(remote.status)) return res.end();
      res.send(Buffer.from(await remote.arrayBuffer()));
    })().catch((e) => {
      if (!res.headersSent) res.status(502).json({ error: "Could not reach RinDrow account services. Check your connection and try again." });
      console.warn(`[desktop] hosted service request failed: ${e.message}`);
    });
  });
}

mountUserProductRoutes(app, { wrap, store, publisher });

// ---------------------------------------------------------------- projects
// Price quote (spending safety): the credit cost of a job plus a one-time token
// to send back when starting it, and the user's current balance and daily limit.
app.post("/api/quote", requireUser, wrap(async (req, res) => {
  const body = req.body || {};
  const options = parseOptions(body, req.user.plan);
  const quote = issueQuote({ userId: req.user.id, durationSec: Number(body.durationSec) || 0, options });
  res.set("Cache-Control", "no-store");
  res.json({ ...quote, balance: Number(req.user.credits), daily: await dailyCapStatus(req.user) });
}));

// Create: multipart file upload OR { url } JSON. Honors Idempotency-Key (per
// user), so a retried / double-submitted request returns the original project.
app.post("/api/projects", assignId, upload.single("file"), wrap(async (req, res) => {
  if (process.env.DESKTOP_MODE === "1" && (!desktopAccessToken || !req.user)) throw new AuthError(401, "Sign in before creating a project.", "auth_required");
  // Guests (no account) must pass the human check: stops bots using RinDrow as a free downloader.
  if (!req.user && process.env.DESKTOP_MODE !== "1") {
    try { await requireHuman(req); } catch (e) { if (req.file) fs.rmSync(req.file.path, { force: true }); throw e; }
  }
  const owner = req.user ? req.user.id : ensureGuest(req, res);
  const scope = `create:${owner}`;
  const key = IdempotencyStore.readKey(req);
  const body = req.body || {};
  const options = parseOptions(body, req.user ? req.user.plan : "free");
  if (options.story?.media?.length) { // only media this account uploaded
    options.story.media = options.story.media.filter((m) => fs.existsSync(path.join(STORY_MEDIA_DIR, String(owner), m.id)));
  }
  await requireLlmForCaptions(options, req);
  if (req.user && body.brandKitId && body.brandKitId !== "none") await applyBrandKit(options, req.user.id, body.brandKitId);
  enforcePlanWatermark(options, req.user);
  enforcePlanOverlays(options, req.user);
  if (process.env.DESKTOP_MODE === "1") await syncDesktopAssets(options, owner);
  const fp = IdempotencyStore.fingerprint(scope, {
    options, url: body.url || null, file: req.file ? [req.file.originalname, req.file.size] : null, fromClip: body.fromClip || null,
  });
  const replay = idem.lookup(scope, key, fp);
  if (replay && store.get(replay.id)) {
    if (req.file) fs.rmSync(req.file.path, { force: true }); // duplicate upload: discard
    res.set("Idempotent-Replayed", "true");
    return res.status(200).json(replay);
  }

  const mine = store.list().filter((p) => p.ownerId === owner);
  const active = mine.filter((p) => ["queued", "running"].includes(p.status)).length;
  if (!req.user) {
    if (mine.length >= GUEST_MAX_PROJECTS) {
      throw new AuthError(401, `Create a free account to make more than ${GUEST_MAX_PROJECTS} projects. Your clips come with you.`, "auth_required");
    }
    if (active >= 1) throw new HttpError(429, "Your video is still processing. Wait for it to finish, or create a free account to run more.");
    guestCreateLimit.hit(`guest:${req.ip}`);
    // Guest trial: try everything that shows the product off, within limits.
    // Downloading, publishing and the rest need a free account.
    if (req.file && req.file.size > GUEST_MAX_UPLOAD_MB * 1024 * 1024) {
      fs.rmSync(req.file.path, { force: true });
      throw new AuthError(401, `Videos over ${GUEST_MAX_UPLOAD_MB} MB need a free account.`, "auth_required");
    }
    Object.assign(options, {
      model: "base", n: Math.min(options.n || 8, 10), captionLang: null,
      quality: options.quality === "1080" ? "720" : options.quality, guestLimits: true,
    });
  } else if (active >= MAX_ACTIVE_PER_USER) {
    throw new HttpError(429, `You already have ${active} video${active === 1 ? "" : "s"} processing. Wait for one to finish.`);
  }

  // Credit gate (signed-in users). durationSec is a client estimate; the real
  // charge happens on success from the probed source length. For links the
  // duration isn't known yet, so we gate on the minimum and charge the real
  // amount once it's fetched.
  let quote = null;
  if (req.user && process.env.DESKTOP_MODE !== "1") {
    const est = creditBreakdown({ durationSec: Number(body.durationSec) || 0, options });
    if (Number(req.user.credits) < est.total) {
      throw new HttpError(402, `This needs about ${est.total} credit${est.total === 1 ? "" : "s"}, but you have ${req.user.credits}. Add credits or upgrade your plan to keep going.`);
    }
    await assertDailyCap(req.user, est.total);
    // A confirm token (spending safety): verify now, spend once the job is enqueued.
    if (body.quoteToken) quote = verifyQuote(body.quoteToken, { userId: req.user.id });
  }

  let source;
  if (req.file) {
    source = { kind: "upload", name: req.file.originalname.slice(0, 200), input: req.file.path };
    // Phones name videos with random ids (EBF6BA8E-..., IMG_1234): show something readable instead.
    const base = path.basename(req.file.originalname, path.extname(req.file.originalname));
    if (/^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(base) || /^(img|vid|mov|pxl|dsc|video|trim|rpreplay)[_-]?[\w-]*\d{3,}/i.test(base) || /^\d{8,}$/.test(base)) {
      source.title = `Video from ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
    }
  } else if (body.localPath && process.env.DESKTOP_MODE === "1") {
    const lp = path.resolve(String(body.localPath));
    if (!MEDIA_EXTS.has(path.extname(lp).toLowerCase()) || !fs.existsSync(lp) || !fs.statSync(lp).isFile()) {
      throw new HttpError(400, "Choose a video or audio file.");
    }
    source = { kind: "upload", name: path.basename(lp).slice(0, 200), input: lp };
  } else if (body.fromClip && req.user) {
    // A finished clip of yours as the new video (e.g. a movie recap split into Shorts).
    const [srcId, clipId] = String(body.fromClip).split("/");
    if (!/^clip_\d{1,3}$/.test(clipId || "")) throw new HttpError(400, "Choose one of your clips.");
    const from = await findProject(req, srcId);
    const plain = path.join(PROJECTS_DIR, from.id, "clips", `${clipId}.mp4`);
    const clean = path.join(PROJECTS_DIR, from.id, "clips", `${clipId}.clean.mp4`);
    const clipPath = fs.existsSync(clean) ? clean : plain; // no captions burned in: the Shorts add their own
    if (!fs.existsSync(clipPath)) throw new HttpError(404, "That clip isn't ready.");
    const copy = path.join(UPLOADS_DIR, `${req.projectId}.mp4`);
    fs.copyFileSync(clipPath, copy);
    const clip = (from.clips || []).find((c) => c.id === clipId);
    const name = `${(clip?.title || from.source?.title || "Recap").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 150)}.mp4`;
    source = { kind: "upload", name, input: copy, title: name.replace(/\.mp4$/, "") };
  } else if (options.mode === "story") {
    const title = (options.story.topic || options.story.script.split(/[.!?\n]/)[0] || "Story video").trim().slice(0, 120);
    source = { kind: "story", name: title, title };
  } else if (body.url) {
    const href = await validatePublicUrl(body.url);
    source = { kind: "url", name: href, input: href };
  } else {
    throw new HttpError(400, "Provide a video file or a valid http(s) link.");
  }

  const id = req.projectId;
  let desktopTicket = null;
  if (process.env.DESKTOP_MODE === "1") {
    desktopTicket = await hostedDesktopRequest("/api/desktop/jobs/reserve", {
      projectId: id,
      requestId: `${id}.${crypto.randomBytes(12).toString("hex")}`,
      seconds: Number(body.durationSec) || 0,
      model: options.model,
      overlays: !!options.brandKit?.overlays,
    });
  }
  fs.mkdirSync(path.join(PROJECTS_DIR, id), { recursive: true });
  const project = store.create({ id, ownerId: owner, source, options, idempotencyKey: key });
  if (desktopTicket) {
    project.desktopTicketId = desktopTicket.ticketId;
    store.update(id, { desktopTicketId: desktopTicket.ticketId }, { immediate: true });
  }
  try {
    jobs.enqueue(id);
    if (desktopTicket?.ticketId) await hostedDesktopRequest(`/api/desktop/jobs/${desktopTicket.ticketId}/start`, {});
  } catch (e) {
    jobs.cancel(id);
    if (desktopTicket?.ticketId) await releaseDesktopTicket(desktopTicket.ticketId).catch(() => {});
    store.update(id, { status: "error", error: e.message }, { immediate: true });
    throw new HttpError(429, e.message);
  }
  persistProject(project);
  if (quote) spendQuote(quote); // the job is running: burn the confirm token
  const result = { id, status: project.status };
  idem.remember(scope, key, fp, result);
  res.status(201).json(result);
}));

app.get("/api/projects", (req, res) => {
  if (!req.actorId) return res.json([]);
  res.json(store.list().filter((p) => p.ownerId === req.actorId).map(summaryView).slice(0, 200));
});

app.get("/api/projects/:id", wrap(async (req, res) => {
  res.json(projectView(await findProject(req, req.params.id)));
}));

app.post("/api/projects/:id/cancel", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  if (!jobs.cancel(p.id)) throw new HttpError(409, "This project isn't running.");
  res.json({ ok: true });
}));

// Retry a failed / interrupted / canceled run. The engine resumes from its
// cache (transcript, analysis, LLM scores), so this is cheap and idempotent.
app.post("/api/projects/:id/retry", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  if (jobs.isActive(p.id)) return res.json(projectView(p));
  if (!store.get(p.id)) throw new HttpError(409, "This project can't be retried.");
  requireSource(p);
  if (p.source.kind === "upload" && !fs.existsSync(p.source.input)) throw new HttpError(410, "The uploaded file is gone. Start a new project.");
  let newTicket = null;
  if (process.env.DESKTOP_MODE === "1") {
    newTicket = await reserveDesktopRun(p.id, p.options);
    store.update(p.id, { desktopTicketId: newTicket.ticketId, desktopTicketSettled: false });
  }
  store.resetForRun(p.id, p.job === "rerender" ? "rerender" : "run");
  await enqueueDesktopRun(p.id, newTicket);
  res.json(projectView(store.get(p.id)));
}));

// "Make N more anyway": the video had fewer standalone moments than asked
// for, and the user wants the full count. Re-runs selection with extra picks
// (transcript, AI scores and finished clips are all reused).
app.post("/api/projects/:id/more", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  if (jobs.isActive(p.id)) return res.json(projectView(p));
  if (p.status !== "done") throw new HttpError(409, "Wait for this project to finish first.");
  if (p.options.mode === "parts") throw new HttpError(409, "This project is split into parts. Change the part length instead.");
  if (p.options.mode === "recap") throw new HttpError(409, "This project is a movie recap. Start a new recap for a different version.");
  if (p.options.mode === "story") throw new HttpError(409, "This is a story video. Start a new one for a different story.");
  requireSource(p);
  if (p.source.kind === "upload" && !fs.existsSync(p.source.input)) throw new HttpError(410, "The uploaded file is gone. Start a new project.");
  const n = req.body?.n != null ? Math.min(100, Math.max(1, parseInt(req.body.n, 10) || p.options.n)) : p.options.n; // up to 100 per project
  if ((p.clips || []).length >= n) throw new HttpError(409, `You already have ${n} clips.`);
  const options = { ...p.options, n, fill: true };
  const ticket = await reserveDesktopRun(p.id, options);
  store.update(p.id, { options, ...(ticket ? { desktopTicketId: ticket.ticketId, desktopTicketSettled: false } : {}) });
  store.resetForRun(p.id, "run");
  await enqueueDesktopRun(p.id, ticket);
  res.json(projectView(store.get(p.id)));
}));

// Language versions of a recap: the same script, translated line by line and voiced by
// a narrator for that language, as a new project (so it posts to its own channel).
// Transcript, beats and script are copied, so only the translation is an AI call.
export const DUB_LANGUAGES = {
  English: ["am_michael", "am_fenrir", "am_puck", "af_heart", "af_bella", "af_nicole", "bm_george", "bm_fable", "bf_emma"],
  Spanish: ["em_alex", "ef_dora"],
  French: ["ff_siwis"],
  Portuguese: ["pm_alex", "pf_dora"],
  Hindi: ["hm_omega", "hf_alpha"],
  Italian: ["im_nicola", "if_sara"],
  Chinese: ["zm_yunxi", "zf_xiaoxiao"],
};
app.post("/api/projects/:id/dub", requireUser, wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  if (p.options?.mode !== "recap" || p.source?.dubOf) throw new HttpError(409, "Language versions are made from a finished movie recap.");
  if (p.status !== "done") throw new HttpError(409, "Wait for this recap to finish first.");
  const language = String(req.body?.language || "");
  const voices = DUB_LANGUAGES[language];
  if (!voices) throw new HttpError(400, "Choose a language.");
  if (language === (p.options.recapLanguage || "English")) throw new HttpError(400, `This recap is already in ${language}.`);
  const raw = String(req.body?.voice || "");
  const voice = voices.includes(raw) || /^el:[A-Za-z0-9]{8,40}$/.test(raw) ? raw : voices[0];
  requireSource(p);
  const dir = path.join(PROJECTS_DIR, p.id);
  const files = ["analysis.json", "recap/beats.json", "recap/script.json"];
  if (!files.every((f) => fs.existsSync(path.join(dir, f)))) throw new HttpError(409, "This recap was made before language versions existed. Make a new recap first.");
  let input;
  try { input = JSON.parse(fs.readFileSync(path.join(dir, "analysis.json"), "utf-8")).source?.path; } catch { input = null; }
  if (!input || !fs.existsSync(input)) throw new HttpError(410, "The original video was cleared to keep storage lean (RinDrow keeps it for 2 days). Start a new recap with the video to make more.");
  const same = store.list().find((d) => d.source?.dubOf === p.id && d.options?.recapLanguage === language && d.status !== "error");
  if (same) throw new HttpError(409, `There's already a ${language} version.`);
  const active = store.list().filter((d) => d.ownerId === req.user.id && ["queued", "running"].includes(d.status)).length;
  if (active >= MAX_ACTIVE_PER_USER) throw new HttpError(429, `You already have ${active} video${active === 1 ? "" : "s"} processing. Wait for one to finish.`);
  const ai = await userAiConfig(req.user.id);
  if (!aiAvailable(ai)) throw new HttpError(503, "Add an AI key in Account settings, or choose a provider configured by RinDrow, to use AI features.");
  const options = { ...p.options, recapLanguage: language, recapVoice: voice, recapDub: true, recapRights: true };
  if (process.env.DESKTOP_MODE !== "1") {
    const est = creditBreakdown({ durationSec: sourceSecondsOf(p.id) || 0, options });
    if (Number(req.user.credits) < est.total) {
      throw new HttpError(402, `This needs about ${est.total} credit${est.total === 1 ? "" : "s"}, but you have ${req.user.credits}. Add credits or upgrade your plan to keep going.`);
    }
    await assertDailyCap(req.user, est.total);
  }
  const id = nanoid(12);
  const to = path.join(PROJECTS_DIR, id);
  fs.mkdirSync(path.join(to, "recap"), { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(to, f));
  const baseTitle = (p.source.title || p.clips?.[0]?.title || "Recap").slice(0, 150);
  const source = { kind: "upload", name: path.basename(input), input, title: `${baseTitle} (${language})`, dubOf: p.id };
  const ticket = await reserveDesktopRun(id, options, sourceSecondsOf(p.id));
  const project = store.create({ id, ownerId: req.user.id, source, options, idempotencyKey: null });
  if (ticket) store.update(id, { desktopTicketId: ticket.ticketId, desktopTicketSettled: false }, { immediate: true });
  await enqueueDesktopRun(id, ticket);
  persistProject(project);
  res.status(201).json({ id });
}));

// Translated subtitles (.srt) for every clip of a project, in one engine run.
// Cached per line by the engine, so asking again is instant.
const translating = new Map(); // `${projectId}:${lang}` -> Promise
function runEngine(args, timeoutMs, ai, failMessage = "We couldn't translate these subtitles. Please try again.") {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, ["-m", "reelforge", ...args], {
      cwd: ENGINE_DIR,
      env: {
        ...process.env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8",
        ...(ai ? engineAiEnv(ai) : {}),
      },
      windowsHide: true,
    });
    let err = "";
    child.stderr.on("data", (d) => { err = (err + d.toString("utf-8")).slice(-8000); });
    child.stdout.resume();
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      const line = err.split(/\r?\n/).reverse().find((l) => l.startsWith("ERROR:"));
      reject(new HttpError(422, line ? line.slice(6).trim() : failMessage));
    });
  });
}

// "Write with AI" in the Publish panel: title, caption, hashtags and tags for one
// clip, from what is said in it, on the AI the user picks (Claude or Gemini).
const aiCopyLimit = new Limiter(30, 60 * 60_000);
app.post("/api/projects/:id/clips/:clipId/ai-copy", requireUser, wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  const clipId = String(req.params.clipId || "");
  if (!CLIP_ID_RE.test(clipId)) throw new HttpError(400, "Unknown clip.");
  if (!fs.existsSync(path.join(PROJECTS_DIR, p.id, "manifest.json"))) throw new HttpError(409, "This project has no clips yet.");
  const platform = ["youtube", "tiktok", "instagram", "facebook"].includes(req.body?.platform) ? req.body.platform : "youtube";
  aiCopyLimit.hit(`aicopy:${req.user.id}`);
  const ai = await userAiConfig(req.user.id);
  const has = (prov) => !!(ai.keys?.[prov] || ai.adminKeys?.[prov]);
  const wanted = ["anthropic", "gemini"].includes(req.body?.provider) ? req.body.provider : null;
  if (wanted && !has(wanted)) throw new HttpError(400, `Connect a ${wanted === "gemini" ? "Gemini" : "Claude"} key in Account settings to use it here.`);
  if (!aiAvailable(ai)) throw new HttpError(400, "Connect an AI key in Account settings (AI providers) to write with AI.");
  const cfg = wanted ? { ...ai, preferred: wanted } : ai;
  const out = path.join(os.tmpdir(), `rf-copy-${crypto.randomBytes(6).toString("hex")}.json`);
  const lane = loadLane(req.user.id).lane;
  try {
    await runEngine(["copy", path.join(PROJECTS_DIR, p.id), "--clip", clipId, "--platform", platform, "--out", out, ...(lane ? ["--lane", lane] : [])], 120_000, cfg,
      "The AI couldn't write this post. Try again.");
    const data = JSON.parse(fs.readFileSync(out, "utf-8"));
    // The angle that has done best on this channel goes first (Results, 3+ posts each).
    const bestAngle = analyseResults(postsOf(req.user.id)).recommend.angle;
    if (bestAngle && Array.isArray(data.titles)) data.titles.sort((a, b) => (b.angle === bestAngle) - (a.angle === bestAngle));
    res.json({ title: data.title, caption: data.caption, hashtags: data.hashtags || [], tags: data.tags || [],
      titles: Array.isArray(data.titles) ? data.titles.slice(0, 3) : [], thumbnail: Array.isArray(data.thumbnail) ? data.thumbnail.slice(0, 3) : [],
      lane, provider: wanted || cfg.preferred });
  } finally {
    fs.rmSync(out, { force: true });
  }
}));

app.post("/api/projects/:id/translate", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  const lang = req.body?.lang;
  if (!isLanguage(lang)) throw new HttpError(400, "Pick a language.");
  requireSource(p);
  const ai = await userAiConfig(req.user?.id);
  if (!aiAvailable(ai)) throw new HttpError(503, "Add an AI key in Account settings, or choose a provider configured by RinDrow, to use AI features.");
  if (!fs.existsSync(path.join(PROJECTS_DIR, p.id, "candidates.json"))) throw new HttpError(409, "This project has no clips yet.");
  const clipId = req.body?.clipId;
  const want = clipId && CLIP_ID_RE.test(clipId) ? path.join(PROJECTS_DIR, p.id, "clips", `${clipId}.${lang}.srt`) : null;
  if (!want || !fs.existsSync(want)) {
    const k = `${p.id}:${lang}`;
    if (!translating.has(k)) {
      translating.set(k, runEngine(["translate", path.join(PROJECTS_DIR, p.id), "--lang", lang], 5 * 60_000, ai)
        .finally(() => translating.delete(k)));
    }
    await translating.get(k);
  }
  res.json({ ok: true, lang, language: LANGUAGES[lang] });
}));

// Re-render with a new look (aspect / captions / effects), no re-transcription.
app.post("/api/projects/:id/rerender", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  requireSource(p);
  const isRecap = p.options?.mode === "recap";
  if (isRecap && !fs.existsSync(path.join(PROJECTS_DIR, p.id, "recap", "candidate.json"))) {
    throw new HttpError(409, "This recap was made before recaps could be restyled. Make a new recap to change its format or captions.");
  }
  if (!store.get(p.id)) throw new HttpError(409, "This project can't be re-rendered.");
  if (jobs.isActive(p.id)) throw new HttpError(409, "This project is already processing.");
  if (!fs.existsSync(path.join(PROJECTS_DIR, p.id, "candidates.json"))) {
    throw new HttpError(409, "Nothing to re-render yet. The first run hasn't selected clips.");
  }
  // a recap keeps its script, voice and rights confirmation: only the look changes
  const merged = parseOptions({ ...p.options, ...req.body, model: p.options.model, n: p.options.n, ...(isRecap ? { mode: "recap", recapRights: true } : {}) });
  if (p.options.fill) merged.fill = true;
  if (merged.mode !== "story" || merged.captionLang) await requireLlmForCaptions(merged, req); // a story's script is already written
  const kitId = req.body?.brandKitId;
  if (kitId === "none") Object.assign(merged, { brandKit: null, brandKitId: null, brandKitName: null });
  else if (kitId && isUserId(req.user)) await applyBrandKit(merged, req.user.id, kitId);
  else Object.assign(merged, { brandKit: p.options.brandKit || null, brandKitId: p.options.brandKitId || null, brandKitName: p.options.brandKitName || null });
  enforcePlanWatermark(merged, req.user);
  enforcePlanOverlays(merged, req.user);
  if (process.env.DESKTOP_MODE === "1") await syncDesktopAssets(merged, p.ownerId);
  const ticket = await reserveDesktopRun(p.id, merged);
  if (ticket) store.update(p.id, { desktopTicketId: ticket.ticketId, desktopTicketSettled: false });
  store.update(p.id, { options: { ...merged, instruction: p.options.instruction } });
  store.resetForRun(p.id, "rerender");
  await enqueueDesktopRun(p.id, ticket);
  res.json(projectView(store.get(p.id)));
}));

// Recap Studio: edit a finished recap's lines, shots, voice and music, then it runs again
// (transcript, script and voiced sentences reused; only changed lines are re-voiced).
function recapScriptPath(p) {
  return path.join(PROJECTS_DIR, p.id, "recap", "script.json");
}
async function studioProject(req) {
  const p = await findProject(req, req.params.id);
  if (p.options?.mode !== "recap") throw new HttpError(409, "Only recaps open in Recap Studio.");
  if (!fs.existsSync(recapScriptPath(p))) throw new HttpError(409, "This recap's script isn't there any more. Make a new recap.");
  return p;
}
app.get("/api/projects/:id/recap/studio", requireUser, wrap(async (req, res) => {
  const p = await studioProject(req);
  const script = JSON.parse(fs.readFileSync(recapScriptPath(p), "utf8"));
  res.set("Cache-Control", "no-store").json({
    lines: studioView(script), strength: script.strength || "standard", edited: !!script.edited,
    voice: p.options.recapVoice || "am_michael", music: p.options.music || "off",
    brollReady: !!(getSetting("PEXELS_API_KEY") || getSetting("PIXABAY_API_KEY")), cost: PRICING.studioRender,
  });
}));
app.post("/api/projects/:id/recap/studio", requireUser, wrap(async (req, res) => {
  const p = await studioProject(req);
  if (jobs.isActive(p.id)) throw new HttpError(409, "This recap is already processing.");
  if (p.status !== "done") throw new HttpError(409, "Wait for the recap to finish first.");
  requireSource(p);
  if (p.source.kind === "upload" && !fs.existsSync(p.source.input)) throw new HttpError(410, "The film file is gone (RinDrow keeps videos for 6 days). Make a new recap.");
  const file = recapScriptPath(p);
  const script = JSON.parse(fs.readFileSync(file, "utf8"));
  let next;
  try { next = applyStudioEdits(script, req.body?.lines); } catch (e) { throw new HttpError(400, e.message); }
  const merged = parseOptions({ ...p.options, mode: "recap", recapRights: true,
    ...(req.body?.voice ? { recapVoice: req.body.voice } : {}), ...(req.body?.music ? { music: req.body.music } : {}) });
  const voiceChanged = merged.recapVoice !== p.options.recapVoice;
  const musicChanged = (merged.music || "off") !== (p.options.music || "off");
  if (!next.changed && !voiceChanged && !musicChanged) throw new HttpError(400, "Nothing changed yet. Edit a line, a shot, the voice or the music first.");
  if (process.env.DESKTOP_MODE !== "1" && Number(req.user.credits) < PRICING.studioRender) {
    throw new HttpError(402, `Re-rendering your edits needs ${PRICING.studioRender} credits, but you have ${req.user.credits}. Add credits or upgrade your plan.`);
  }
  if (process.env.DESKTOP_MODE !== "1") await assertDailyCap(req.user, PRICING.studioRender);
  const original = path.join(PROJECTS_DIR, p.id, "recap", "script.ai.json");
  if (!fs.existsSync(original)) fs.copyFileSync(file, original); // the AI's first script, kept once
  writeJsonAtomic(file, next.script);
  store.update(p.id, { options: { ...p.options, recapVoice: merged.recapVoice, music: merged.music }, studioCharge: true });
  store.addLog(p.id, "Recap Studio: making the recap again with your edits");
  store.resetForRun(p.id, "run");
  await enqueueDesktopRun(p.id, null);
  res.json(projectView(store.get(p.id)));
}));

app.delete("/api/projects/:id", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  jobs.cancel(p.id);
  deleteProjectFiles(p);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- watermark logos
// Users upload their own logo (PNG/JPEG/WebP, max 2 MB). The file type is
// checked from its bytes, never trusted from the name, and stored per owner.
const logoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
const LOGO_DIR = path.join(DATA_DIR, "logos");
function sniffImage(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") return "png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}
app.post("/api/watermark/logo", (req, res, next) => logoUpload.single("file")(req, res, (err) => {
  if (err) return next(new HttpError(400, err.code === "LIMIT_FILE_SIZE" ? "Logos can be up to 2 MB." : "Upload failed."));
  next();
}), wrap(async (req, res) => {
  if (!req.file) throw new HttpError(400, "Choose an image.");
  const ext = sniffImage(req.file.buffer);
  if (!ext) throw new HttpError(400, "Use a PNG, JPG or WebP image. PNG with transparency looks best.");
  const dir = path.join(LOGO_DIR, req.user.id);
  fs.mkdirSync(dir, { recursive: true });
  const id = `${nanoid(16)}.${ext}`;
  fs.writeFileSync(path.join(dir, id), req.file.buffer);
  res.status(201).json({ id, url: `/api/watermark/logo/${id}` });
}));
app.get("/api/watermark/logo/:id", wrap(async (req, res) => {
  if (!LOGO_ID_RE.test(req.params.id)) throw new HttpError(404, "Not found");
  const file = path.join(LOGO_DIR, req.user.id, req.params.id);
  if (!fs.existsSync(file)) throw new HttpError(404, "Not found");
  res.set("Cache-Control", "private, max-age=86400");
  res.sendFile(file);
}));

// ---------------------------------------------------------------- brand overlay assets
// Stickers and outro cards: PNG, JPEG, WebP or animated GIF, up to 6 MB,
// type checked from the bytes, stored per owner.
// Your own images and clips for Story scenes. Checked by their first bytes, not their name.
const STORY_MEDIA_DIR = path.join(DATA_DIR, "story-media");
const storyMediaUpload = multer({
  storage: multer.diskStorage({ destination: UPLOADS_DIR, filename: (_r, _f, cb) => cb(null, `sm_${nanoid(12)}.part`) }),
  limits: { fileSize: 200 * 1024 * 1024, files: 1 },
});
const storyMediaLimit = new Limiter(60, 60 * 60_000);
function runCleanMedia(src, out) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, ["-m", "reelforge", "clean-media", src, out], { cwd: ENGINE_DIR, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    let err = "";
    child.stderr.on("data", (d) => { err = (err + d.toString("utf8")).slice(-2000); });
    const timer = setTimeout(() => child.kill(), 120_000);
    child.on("error", () => { clearTimeout(timer); reject(new HttpError(500, "Couldn't save that file.")); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(out)) return resolve();
      fs.rmSync(out, { force: true });
      const line = err.split(/\r?\n/).reverse().find((l) => l.startsWith("ERROR:"));
      reject(new HttpError(400, line && !/Traceback/.test(line) ? line.slice(6).trim().slice(0, 200) : "Couldn't read that file. Try saving it again as PNG, JPG or MP4."));
    });
  });
}
function sniffClip(buf) {
  if (buf.length > 12 && buf.toString("ascii", 4, 8) === "ftyp") return buf.toString("ascii", 8, 10) === "qt" ? "mov" : "mp4";
  if (buf.length > 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return "webm";
  return null;
}
app.post("/api/story-media", (req, res, next) => storyMediaUpload.single("file")(req, res, (err) => {
  if (err) return next(new HttpError(400, err.code === "LIMIT_FILE_SIZE" ? "Images and clips can be up to 200 MB." : "Upload failed."));
  next();
}), wrap(async (req, res) => {
  const drop = () => req.file && fs.rmSync(req.file.path, { force: true });
  if (!isUserId(req.user)) { drop(); throw new AuthError(401, "Create a free account to add your own images.", "auth_required"); }
  try { storyMediaLimit.hit(`sm:${req.user.id}`); } catch (e) { drop(); throw e; }
  if (!req.file) throw new HttpError(400, "Choose an image or a video clip.");
  const head = Buffer.alloc(16);
  const fd = fs.openSync(req.file.path, "r");
  fs.readSync(fd, head, 0, 16, 0);
  fs.closeSync(fd);
  const image = sniffImage(head);
  const ext = image || sniffClip(head);
  if (!ext) { drop(); throw new HttpError(400, "Use a PNG, JPG or WebP image, or an MP4, MOV or WebM clip."); }
  if (image && req.file.size > 25 * 1024 * 1024) { drop(); throw new HttpError(400, "Images can be up to 25 MB."); }
  const dir = path.join(STORY_MEDIA_DIR, req.user.id);
  fs.mkdirSync(dir, { recursive: true });
  const id = `${nanoid(16)}.${ext}`;
  const typed = `${req.file.path}.${ext}`; // the engine reads the format from the name
  fs.renameSync(req.file.path, typed);
  try {
    await runCleanMedia(typed, path.join(dir, id)); // stored without metadata (location, device, software, notes)
  } finally {
    fs.rmSync(typed, { force: true });
  }
  res.status(201).json({ id, kind: image ? "image" : "clip" });
}));

const assetUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024, files: 1 } });
const ASSET_DIR = path.join(DATA_DIR, "brand-assets");
const ASSET_RE = /^[A-Za-z0-9_-]{10,40}\.(png|jpg|webp|gif)$/;
app.post("/api/brand/assets", (req, res, next) => assetUpload.single("file")(req, res, (err) => {
  if (err) return next(new HttpError(400, err.code === "LIMIT_FILE_SIZE" ? "Images and GIFs can be up to 6 MB." : "Upload failed."));
  next();
}), wrap(async (req, res) => {
  if (!isUserId(req.user)) throw new AuthError(401, "Create a free account to upload brand assets.", "auth_required");
  if (!canUseOverlays(req.user)) throw new HttpError(402, "Brand overlays are part of the Pro plan.");
  if (!req.file) throw new HttpError(400, "Choose an image or GIF.");
  const b = req.file.buffer;
  const ext = sniffImage(b) || (b.length > 6 && b.toString("ascii", 0, 3) === "GIF" ? "gif" : null);
  if (!ext) throw new HttpError(400, "Use a PNG, JPG, WebP or GIF.");
  const dir = path.join(ASSET_DIR, req.user.id);
  fs.mkdirSync(dir, { recursive: true });
  const id = `${nanoid(16)}.${ext}`;
  fs.writeFileSync(path.join(dir, id), b);
  res.status(201).json({ id, url: `/api/brand/assets/${id}` });
}));
app.get("/api/brand/assets/:id", wrap(async (req, res) => {
  if (!ASSET_RE.test(req.params.id) || !isUserId(req.user)) throw new HttpError(404, "Not found");
  const file = path.join(ASSET_DIR, req.user.id, req.params.id);
  if (!fs.existsSync(file)) throw new HttpError(404, "Not found");
  res.set("Cache-Control", "private, max-age=86400");
  res.sendFile(file);
}));

// ---------------------------------------------------------------- desktop download
// The Windows installer: DESKTOP_WINDOWS_INSTALLER, else the newest one built
// in dist-desktop/. Production usually hosts it on a CDN instead
// (VITE_DESKTOP_WINDOWS_URL), and this route is only a fallback.
app.get("/api/downloads/windows", (req, res) => {
  let file = process.env.DESKTOP_WINDOWS_INSTALLER || "";
  if (!file) {
    const found = fs.readdirSync(REPO_ROOT)
      .filter((d) => /^dist-desktop/.test(d))
      .flatMap((d) => (fs.statSync(path.join(REPO_ROOT, d)).isDirectory() ? fs.readdirSync(path.join(REPO_ROOT, d)).map((f) => path.join(REPO_ROOT, d, f)) : []))
      .filter((f) => /RinDrow-Setup-[^\/]*\.exe$/i.test(f))
      .sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs);
    if (found.length) file = found[0];
  }
  if (!file || !fs.existsSync(file)) return res.status(404).json({ error: "The Windows installer isn't available yet." });
  res.download(file, "RinDrow-Setup.exe");
});

// ---------------------------------------------------------------- partner referrals
// A visit with ?ref=CODE (any page): remembers the partner for 60 days.
const refVisitLimit = new Limiter(60, 60 * 60_000);
const partnerAdmin = requireRole("superadmin", "staff");
app.post("/api/ref/visit", wrap(async (req, res) => {
  refVisitLimit.hit(`ref:${req.ip}`);
  res.json({ ok: await trackVisit(req, res, req.body?.code) });
}));
// The signed-in user's personal invite link and results.
app.get("/api/invite", requireUser, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store").json(await myInvite(req.user));
}));
app.get("/api/admin/partners", partnerAdmin, wrap(async (_req, res) => {
  res.set("Cache-Control", "no-store").json({ partners: await listPartners(), kinds: PARTNER_KINDS, baseUrl: config.webBaseUrl });
}));
app.post("/api/admin/partners", partnerAdmin, wrap(async (req, res) => {
  await createPartner(req.body || {});
  res.status(201).json({ partners: await listPartners() });
}));
app.patch("/api/admin/partners/:id", partnerAdmin, wrap(async (req, res) => {
  await updatePartner(String(req.params.id), req.body || {});
  res.json({ partners: await listPartners() });
}));
app.get("/api/admin/partners/:id/events", partnerAdmin, wrap(async (req, res) => {
  res.set("Cache-Control", "no-store").json({ events: await partnerEvents(String(req.params.id)) });
}));
app.get("/api/admin/referrals.csv", partnerAdmin, wrap(async (_req, res) => {
  res.set("Content-Type", "text/csv; charset=utf-8").set("Content-Disposition", `attachment; filename="rindrow-referrals-${new Date().toISOString().slice(0, 10)}.csv"`).send(await referralsCsv());
}));

// ---------------------------------------------------------------- explainers (pilot)
// Topic -> animated explainer on Claude Managed Agents, billed to the user's own key.
const explainerCreateLimit = new Limiter(10, 60 * 60_000);
const explainerGate = (req, _res, next) => {
  if (process.env.DESKTOP_MODE === "1" || !canUseExplainers(req.user)) return next(new ExplainerError(404, "Not found."));
  next();
};
app.get("/api/explainers", requireUser, explainerGate, (req, res) => {
  res.set("Cache-Control", "no-store").json({ explainers: listExplainers(req.user.id).map(explainerView) });
});
app.post("/api/explainers", requireUser, explainerGate, wrap(async (req, res) => {
  explainerCreateLimit.hit(req.user.id);
  res.status(201).json({ explainer: explainerView(await createExplainer(req.user, req.body || {})) });
}));
app.get("/api/explainers/:id", requireUser, explainerGate, (req, res) => {
  res.set("Cache-Control", "no-store").json({ explainer: explainerView(getExplainer(req.user, req.params.id)) });
});
app.get("/api/explainers/:id/topic", requireUser, explainerGate, (req, res) => {
  res.set("Cache-Control", "no-store").json({ topic: explainerTopic(req.user, req.params.id) });
});
app.post("/api/explainers/:id/cancel", requireUser, explainerGate, (req, res) => {
  res.json({ explainer: explainerView(cancelExplainer(req.user, req.params.id)) });
});
app.delete("/api/explainers/:id", requireUser, explainerGate, (req, res) => {
  deleteExplainer(req.user, req.params.id);
  res.json({ ok: true });
});
app.get("/api/explainers/:id/video", requireUser, explainerGate, (req, res) => {
  const { file, title } = explainerVideo(req.user, req.params.id);
  res.set("Cache-Control", "private, no-store");
  if (req.query.download === "1") return res.download(file, `RinDrow - ${title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "Explainer"}.mp4`);
  res.sendFile(file);
});

// ---------------------------------------------------------------- clip editor
// Trim a clip and fix caption words, then re-render just that clip. Edits are
// stored next to the clip (clips/<id>.edits.json) and applied by the engine.
const SOUND_KINDS = [
  ["whoosh", "Whoosh"], ["swoosh", "Swoosh"], ["pop", "Pop"], ["ding", "Ding"],
  ["riser", "Riser"], ["boom", "Boom"], ["impact", "Impact"], ["bass", "Bass drop"], ["intensify", "Intensify"],
];
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf-8")); } catch { return null; } };

function clipBounds(projectDir, clipId) {
  const plan = readJson(path.join(projectDir, "clips", `${clipId}.plan.json`));
  if (plan && Number.isFinite(plan.in) && Number.isFinite(plan.out)) return { start: plan.in, end: plan.out };
  const cand = (readJson(path.join(projectDir, "candidates.json")) || []).find((c) => c.id === clipId && c.selected);
  return cand ? { start: cand.start, end: cand.end } : null;
}

app.get("/api/projects/:id/clips/:clipId/editor", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  const { clipId } = req.params;
  if (!CLIP_ID_RE.test(clipId)) throw new HttpError(404, "Not found");
  const dir = path.join(PROJECTS_DIR, p.id);
  const analysis = readJson(path.join(dir, "analysis.json"));
  const bounds = clipBounds(dir, clipId);
  if (!analysis || !bounds) throw new HttpError(409, "This clip can't be edited yet.");
  const edits = readJson(path.join(dir, "clips", `${clipId}.edits.json`)) || {};
  const start = Number.isFinite(edits.start) ? edits.start : bounds.start;
  const end = Number.isFinite(edits.end) ? edits.end : bounds.end;
  const duration = analysis.source?.duration || end;
  const from = Math.max(0, Math.min(start, bounds.start) - 20);
  const to = Math.min(duration, Math.max(end, bounds.end) + 20);
  const words = (analysis.words || [])
    .filter((w) => w.end > from && w.start < to)
    .map((w) => ({ ms: String(Math.round(w.start * 1000)), start: w.start, end: w.end, text: w.text }));
  const plan = readJson(path.join(dir, "clips", `${clipId}.plan.json`));
  const auto = (plan?.effects?.sfx_events || []).map(([t, kind]) => ({ t: Math.round((t + (plan.in || 0)) * 1000) / 1000, kind }));
  const sounds = Array.isArray(edits.sfx) ? edits.sfx : auto;
  res.json({
    clipId, start, end, original: bounds, from, to, duration, words, overrides: edits.words || {},
    sounds, soundsCustom: Array.isArray(edits.sfx), soundKinds: SOUND_KINDS,
    // per-clip mirror (null = follow the project) and text added on top
    mirror: typeof edits.mirror === "boolean" ? edits.mirror : null, projectMirror: !!p.options?.mirror,
    texts: Array.isArray(edits.texts) ? edits.texts : [],
    reaction: edits.reaction || null,
    // B-roll cutaways (clip seconds): this clip's own list, else what the last render chose
    broll: Array.isArray(edits.broll) ? edits.broll : (readJson(path.join(dir, "clips", `${clipId}.broll.json`)) || []).map((x) => ({ t: x.t, d: x.d, query: x.query })),
    brollCustom: Array.isArray(edits.broll), brollOn: ["light", "more"].includes(p.options?.broll),
    brollReady: !!(getSetting("PEXELS_API_KEY") || getSetting("PIXABAY_API_KEY")),
    layout: edits.layout || null, projectLayout: p.options?.reframe === "smart" ? (p.options.layoutLock || "auto") : null,
    edited: !!(edits.start || edits.words || edits.sfx || edits.texts?.length || typeof edits.mirror === "boolean"),
  });
}));

// The user's own reaction video for one clip (face cam, commentary): shown
// picture-in-picture or stacked, synced to the clip's start. Up to 1 GB.
// Talking pauses {at, dur} and reaction stamps {t, kind} from the reaction recorder.
const STAMP_KINDS = ["lol", "fire", "wow", "dead", "facts", "cap", "love"];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
function cleanHolds(list) {
  return (Array.isArray(list) ? list : []).slice(0, 50)
    .map((h) => ({ at: Math.round(num(h?.at) * 1000) / 1000, dur: Math.round(num(h?.dur) * 1000) / 1000 }))
    .filter((h) => h.at >= 0 && h.at < 36000 && h.dur >= 0.3 && h.dur <= 600);
}
function cleanStamps(list) {
  return (Array.isArray(list) ? list : []).slice(0, 60)
    .map((x) => ({ t: Math.round(num(x?.t) * 1000) / 1000, kind: String(x?.kind || "") }))
    .filter((x) => x.t >= 0 && x.t < 36000 && STAMP_KINDS.includes(x.kind));
}
const reactionUpload = multer({
  storage: multer.diskStorage({ destination: UPLOADS_DIR, filename: (_r, f, cb) => cb(null, `rx_${nanoid(12)}${path.extname(f.originalname).toLowerCase()}`) }),
  limits: { fileSize: 1024 * 1024 * 1024, files: 1 },
  fileFilter: (_r, f, cb) => cb(null, [".mp4", ".mov", ".webm", ".mkv", ".m4v"].includes(path.extname(f.originalname).toLowerCase())),
});
app.post("/api/projects/:id/clips/:clipId/reaction", (req, res, next) => reactionUpload.single("file")(req, res, (err) => {
  if (err) return next(new HttpError(400, err.code === "LIMIT_FILE_SIZE" ? "Reaction videos can be up to 1 GB." : "Upload failed."));
  next();
}), wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  const { clipId } = req.params;
  if (!CLIP_ID_RE.test(clipId)) throw new HttpError(404, "Not found");
  if (!req.file) throw new HttpError(400, "Choose a video file (MP4, MOV, WEBM or MKV).");
  if (p.sourcePurgedAt) { fs.rmSync(req.file.path, { force: true }); requireSource(p); }
  const dir = path.join(PROJECTS_DIR, p.id, "clips");
  const file = path.join(dir, `${clipId}.edits.json`);
  if (!fs.existsSync(path.join(dir, `${clipId}.plan.json`))) { fs.rmSync(req.file.path, { force: true }); throw new HttpError(409, "This clip can't be edited yet."); }
  const prev = readJson(file) || {};
  if (prev.reaction?.file) fs.rmSync(path.join(dir, prev.reaction.file), { force: true });
  const name = `${clipId}.reaction${path.extname(req.file.path)}`;
  fs.renameSync(req.file.path, path.join(dir, name));
  // A recorded reaction brings its talking pauses and reaction stamps (an uploaded file has none).
  const parse = (v) => { try { return JSON.parse(String(v || "[]")); } catch { return []; } };
  const reaction = {
    file: name,
    pos: ["tl", "tr", "bl", "br", "top", "bottom"].includes(req.body?.pos) ? req.body.pos : (prev.reaction?.pos || "tr"),
    audio: req.body?.audio === "mute" ? "mute" : (req.body?.audio === "mix" ? "mix" : (prev.reaction?.audio || "mix")),
    original: req.file.originalname.slice(0, 120),
    holds: cleanHolds(parse(req.body?.holds)), stamps: cleanStamps(parse(req.body?.stamps)),
  };
  fs.writeFileSync(file, JSON.stringify({ ...prev, reaction }));
  res.json({ reaction });
}));

app.post("/api/projects/:id/clips/:clipId/edit", wrap(async (req, res) => {
  if (store.get(req.params.id)?.options?.mode === "recap") throw new HttpError(409, "Movie recaps can't be edited clip by clip yet.");
  const p = await findProject(req, req.params.id);
  const { clipId } = req.params;
  if (!CLIP_ID_RE.test(clipId)) throw new HttpError(404, "Not found");
  if (jobs.isActive(p.id)) throw new HttpError(409, "This project is processing. Try again when it finishes.");
  requireSource(p);
  const dir = path.join(PROJECTS_DIR, p.id);
  const analysis = readJson(path.join(dir, "analysis.json"));
  if (!analysis || !clipBounds(dir, clipId)) throw new HttpError(409, "This clip can't be edited yet.");
  const file = path.join(dir, "clips", `${clipId}.edits.json`);
  const b = req.body || {};
  if (b.reset) {
    fs.rmSync(file, { force: true });
  } else {
    const start = Number(b.start);
    const end = Number(b.end);
    const duration = analysis.source?.duration || Infinity;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > duration + 0.01 || end - start < 3) {
      throw new HttpError(400, "A clip needs to be at least 3 seconds long and inside the video.");
    }
    if (end - start > 600) throw new HttpError(400, "A clip can be up to 10 minutes long.");
    const words = {};
    for (const [k, v] of Object.entries(b.words && typeof b.words === "object" ? b.words : {}).slice(0, 1000)) {
      if (/^\d{1,9}$/.test(k) && typeof v === "string") words[k] = v.replace(/[\u0000-\u001f{}\\]/g, "").trim().slice(0, 40);
    }
    // Sounds: a list replaces the automatic ones for this clip; null = automatic again.
    // (not sent at all: keep this clip's current sounds)
    let sfx = b.sounds === undefined ? (readJson(file) || {}).sfx : undefined;
    if (Array.isArray(b.sounds)) {
      sfx = b.sounds.slice(0, 36)
        .map((x) => ({ t: Math.round(Number(x?.t) * 1000) / 1000, kind: String(x?.kind || "") }))
        .filter((x) => Number.isFinite(x.t) && x.t >= 0 && x.t <= duration && SOUND_KINDS.some(([k]) => k === x.kind));
    }
    // Mirror: true/false for this clip, null = follow the project (not sent: keep).
    const prev = readJson(file) || {};
    const mirror = b.mirror === undefined ? prev.mirror : (typeof b.mirror === "boolean" ? b.mirror : undefined);
    // Layout locked on this clip (smart framing); null = follow the project (not sent: keep).
    const LAYOUT_IDS = ["auto", "solo", "duo", "reaction", "context", "trio"];
    let reaction = prev.reaction || null;
    if (reaction && b.reaction === null) {           // removed in the editor
      fs.rmSync(path.join(dir, "clips", reaction.file), { force: true });
      reaction = null;
    } else if (reaction && b.reaction && typeof b.reaction === "object") {
      reaction = {
        ...reaction,
        pos: ["tl", "tr", "bl", "br", "top", "bottom"].includes(b.reaction.pos) ? b.reaction.pos : reaction.pos,
        audio: b.reaction.audio === "mute" ? "mute" : "mix",
        ...(Array.isArray(b.reaction.holds) ? { holds: cleanHolds(b.reaction.holds) } : {}),
        ...(Array.isArray(b.reaction.stamps) ? { stamps: cleanStamps(b.reaction.stamps) } : {}),
      };
    }
    const layout = b.layout === undefined ? prev.layout : (LAYOUT_IDS.includes(b.layout) ? b.layout : undefined);
    // B-roll: a list of {t (clip s), query} replaces the automatic cutaways; [] = none; null = automatic (not sent: keep).
    let broll = b.broll === undefined ? prev.broll : undefined;
    if (Array.isArray(b.broll)) {
      broll = b.broll.slice(0, 8)
        .map((x) => ({ t: Math.round(Number(x?.t) * 1000) / 1000, query: String(x?.query || "").replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40) }))
        .filter((x) => Number.isFinite(x.t) && x.t >= 0 && x.t <= 600 && x.query);
    }
    // Text on the clip: up to 10 lines, source-time ranges inside the video (not sent: keep).
    let texts = b.texts === undefined ? prev.texts : undefined;
    if (Array.isArray(b.texts)) {
      texts = b.texts.slice(0, 10).map((x) => ({
        text: String(x?.text || "").replace(/[\u0000-\u001f{}\\]/g, "").trim().slice(0, 80),
        start: Math.round(Number(x?.start) * 1000) / 1000,
        end: Math.round(Number(x?.end) * 1000) / 1000,
        pos: ["top", "middle", "bottom"].includes(x?.pos) ? x.pos : "top",
        style: x?.style === "box" ? "box" : "bold",
      })).filter((x) => x.text && Number.isFinite(x.start) && Number.isFinite(x.end) && x.start >= 0 && x.end <= duration + 0.01 && x.end - x.start >= 0.2);
    }
    fs.writeFileSync(file, JSON.stringify({
      start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000, words, ...(sfx ? { sfx } : {}),
      ...(typeof mirror === "boolean" ? { mirror } : {}), ...(texts?.length ? { texts } : {}), ...(layout ? { layout } : {}),
      ...(reaction ? { reaction } : {}), ...(Array.isArray(broll) ? { broll } : {}),
    }));
  }
  const bounds = clipBounds(dir, clipId);
  const ticket = await reserveDesktopRun(p.id, p.options, Math.max(0, (bounds?.end || 0) - (bounds?.start || 0)));
  if (ticket) store.update(p.id, { desktopTicketId: ticket.ticketId, desktopTicketSettled: false });
  store.update(p.id, { rerenderClips: [clipId] });
  store.resetForRun(p.id, "rerender");
  await enqueueDesktopRun(p.id, ticket);
  res.json(projectView(store.get(p.id)));
}));

// The original video, for previewing trims (owner only; supports seeking).
app.get("/api/projects/:id/source", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  const analysis = readJson(path.join(PROJECTS_DIR, p.id, "analysis.json"));
  const file = analysis?.source?.path;
  if (!file || !fs.existsSync(file)) throw new HttpError(404, "The original video isn't available any more.");
  res.set("Cache-Control", "private, max-age=3600");
  res.sendFile(path.resolve(file));
}));

// ---------------------------------------------------------------- clip files
// "RinDrow - How much time - Clip 06.mp4": brand, the clip's title, its number.
function clipDownloadName(p, clipId, ext) {
  const clip = (readJson(path.join(PROJECTS_DIR, p.id, "manifest.json"))?.clips || []).find((c) => c.id === clipId);
  const title = String(clip?.title || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ") // characters filesystems reject
    .replace(/[^\p{L}\p{N}'’!,.&() -]+/gu, " ")
    .replace(/\s+/g, " ").trim().slice(0, 60).replace(/[ .]+$/, "");
  const num = (clipId.match(/(\d+)$/) || [])[1];
  const label = num ? `Clip ${num}` : clipId;
  return `${["RinDrow", title, label].filter(Boolean).join(" - ")}${ext}`;
}

function sendClip(ext, { download = false, type } = {}) {
  return wrap(async (req, res) => {
    const p = await findProject(req, req.params.id);
    if (!CLIP_ID_RE.test(req.params.clipId)) throw new HttpError(404, "Not found");
    const file = path.join(PROJECTS_DIR, p.id, "clips", `${req.params.clipId}${ext}`);
    if (!fs.existsSync(file)) throw new HttpError(404, "Not found");
    res.set("Cache-Control", "private, max-age=604800");
    if (type) res.type(type);
    if (download) return res.download(file, clipDownloadName(p, req.params.clipId, ext));
    res.sendFile(file); // Range requests for seeking
  });
}

// Post cover: a frame of the clip ({ t } in seconds) or the user's picture (multipart "file").
// YouTube gets it as the thumbnail; TikTok and Instagram use the chosen frame.
const coverUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
function runCover(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, ["-m", "reelforge", "cover", ...args], { cwd: ENGINE_DIR, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    let err = "";
    child.stderr.on("data", (d) => { err = (err + d.toString("utf8")).slice(-2000); });
    const timer = setTimeout(() => child.kill(), 60_000);
    child.on("error", () => { clearTimeout(timer); reject(new HttpError(500, "Couldn't make the cover.")); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      const line = err.split(/\r?\n/).reverse().find((l) => l.startsWith("ERROR:"));
      reject(new HttpError(400, line && !/Traceback/.test(line) ? line.slice(6).trim().slice(0, 200) : "Couldn't make the cover."));
    });
  });
}
app.post("/api/projects/:id/clips/:clipId/cover", requireUser, (req, res, next) => coverUpload.single("file")(req, res, (err) => {
  if (err) return next(new HttpError(400, err.code === "LIMIT_FILE_SIZE" ? "Covers can be up to 8 MB." : "Upload failed."));
  next();
}), wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  const clipId = req.params.clipId;
  if (!CLIP_ID_RE.test(clipId)) throw new HttpError(404, "Not found");
  const dir = path.join(PROJECTS_DIR, p.id, "clips");
  const video = path.join(dir, `${clipId}.mp4`);
  if (!fs.existsSync(video)) throw new HttpError(404, "That clip isn't ready.");
  const out = path.join(dir, `${clipId}.cover.jpg`);
  let info;
  if (req.file) {
    const ext = sniffImage(req.file.buffer);
    if (!ext) throw new HttpError(400, "Use a PNG, JPG or WebP picture.");
    const tmp = path.join(dir, `${clipId}.cover-upload.${ext}`);
    fs.writeFileSync(tmp, req.file.buffer);
    try { await runCover(["--out", out, "--image", tmp]); } finally { fs.rmSync(tmp, { force: true }); }
    info = { kind: "image", t: null, at: Date.now() };
  } else {
    const t = Number(req.body?.t);
    const clip = (p.clips || []).find((c) => c.id === clipId);
    if (!Number.isFinite(t) || t < 0 || (clip?.duration && t > clip.duration)) throw new HttpError(400, "Pick a moment inside the clip.");
    await runCover(["--out", out, "--video", video, "--at", String(t)]);
    info = { kind: "frame", t: Math.round(t * 100) / 100, at: Date.now() };
  }
  fs.writeFileSync(path.join(dir, `${clipId}.cover.json`), JSON.stringify(info));
  res.json({ ...info, coverUrl: `/api/projects/${p.id}/clips/${clipId}/cover?v=${info.at}` });
}));
app.delete("/api/projects/:id/clips/:clipId/cover", requireUser, wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  if (!CLIP_ID_RE.test(req.params.clipId)) throw new HttpError(404, "Not found");
  for (const ext of [".cover.jpg", ".cover.json"]) fs.rmSync(path.join(PROJECTS_DIR, p.id, "clips", `${req.params.clipId}${ext}`), { force: true });
  res.json({ ok: true });
}));
app.get("/api/projects/:id/clips/:clipId/cover", sendClip(".cover.jpg"));

// Thumbnail maker: three ready thumbnails (clean frames, the post's words in big letters,
// a dark fade for them to sit on). No AI. Picking one makes it the post's cover.
const thumbsLimit = new Limiter(30, 60 * 60_000);
const THUMB_N = /^[1-3]$/;
function runThumbs(projectDir, clipId, texts) {
  return new Promise((resolve, reject) => {
    const args = ["-m", "reelforge", "thumbs", projectDir, "--clip", clipId, ...texts.flatMap((t) => ["--text", t])];
    const child = spawn(PYTHON_BIN, args, { cwd: ENGINE_DIR, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    let err = "";
    child.stderr.on("data", (d) => { err = (err + d.toString("utf8")).slice(-2000); });
    child.stdout.on("data", (d) => { err = (err + d.toString("utf8")).slice(-2000); });
    const timer = setTimeout(() => child.kill(), 120_000);
    child.on("error", () => { clearTimeout(timer); reject(new HttpError(500, "Couldn't make the thumbnails.")); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      const line = err.split(/\r?\n/).reverse().find((l) => l.startsWith("ERROR:"));
      reject(new HttpError(400, line && !/Traceback/.test(line) ? line.slice(6).trim().slice(0, 200) : "Couldn't make the thumbnails."));
    });
  });
}
const thumbList = (p, clipId) => {
  const list = readJson(path.join(PROJECTS_DIR, p.id, "clips", `${clipId}.thumbs.json`)) || [];
  return list.filter((x) => THUMB_N.test(String(x.n))).map((x) => ({ n: x.n, t: x.t, text: x.text,
    url: `/api/projects/${p.id}/clips/${clipId}/thumbs/${x.n}?v=${encodeURIComponent(x.at || "")}` }));
};
app.get("/api/projects/:id/clips/:clipId/thumbs", requireUser, wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  if (!CLIP_ID_RE.test(req.params.clipId)) throw new HttpError(404, "Not found");
  res.set("Cache-Control", "no-store").json(thumbList(p, req.params.clipId));
}));
app.post("/api/projects/:id/clips/:clipId/thumbs", requireUser, wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  const clipId = req.params.clipId;
  if (!CLIP_ID_RE.test(clipId)) throw new HttpError(404, "Not found");
  const dir = path.join(PROJECTS_DIR, p.id, "clips");
  if (!fs.existsSync(path.join(dir, `${clipId}.plan.json`))) throw new HttpError(404, "That clip isn't ready.");
  thumbsLimit.hit(`thumbs:${req.user.id}`);
  const texts = (Array.isArray(req.body?.texts) ? req.body.texts : [req.body?.text])
    .map((t) => String(t || "").replace(/[\u0000-\u001f{}\\<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean).slice(0, 3);
  await runThumbs(path.join(PROJECTS_DIR, p.id), clipId, texts);
  const at = Date.now();
  const file = path.join(dir, `${clipId}.thumbs.json`);
  const list = (readJson(file) || []).map((x) => ({ ...x, at }));
  fs.writeFileSync(file, JSON.stringify(list));
  res.json(thumbList(p, clipId));
}));
app.get("/api/projects/:id/clips/:clipId/thumbs/:n", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  if (!CLIP_ID_RE.test(req.params.clipId) || !THUMB_N.test(req.params.n)) throw new HttpError(404, "Not found");
  const file = path.join(PROJECTS_DIR, p.id, "clips", `${req.params.clipId}.thumb${req.params.n}.jpg`);
  if (!fs.existsSync(file)) throw new HttpError(404, "Not found");
  res.set("Cache-Control", "private, max-age=86400").sendFile(file);
}));
app.post("/api/projects/:id/clips/:clipId/thumbs/:n/use", requireUser, wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  const { clipId, n } = req.params;
  if (!CLIP_ID_RE.test(clipId) || !THUMB_N.test(n)) throw new HttpError(404, "Not found");
  const dir = path.join(PROJECTS_DIR, p.id, "clips");
  const src = path.join(dir, `${clipId}.thumb${n}.jpg`);
  if (!fs.existsSync(src)) throw new HttpError(404, "Make the thumbnails first.");
  await runCover(["--out", path.join(dir, `${clipId}.cover.jpg`), "--image", src]);
  const made = (readJson(path.join(dir, `${clipId}.thumbs.json`)) || []).find((x) => String(x.n) === n);
  const info = { kind: "made", t: made?.t ?? null, text: made?.text || "", at: Date.now() };
  fs.writeFileSync(path.join(dir, `${clipId}.cover.json`), JSON.stringify(info));
  res.json({ ...info, coverUrl: `/api/projects/${p.id}/clips/${clipId}/cover?v=${info.at}` });
}));

app.get("/api/projects/:id/clips/:clipId/video", sendClip(".mp4"));
app.get("/api/projects/:id/clips/:clipId/thumb", sendClip(".jpg"));
app.get("/api/projects/:id/clips/:clipId/download", sendClip(".mp4", { download: true }));
app.get("/api/projects/:id/clips/:clipId/srt", (req, res, next) => {
  const lang = req.query.lang;
  const ext = isLanguage(lang) ? `.${lang}.srt` : ".srt";
  return sendClip(ext, { download: true, type: "application/x-subrip" })(req, res, next);
});

// ---------------------------------------------------------------- connected accounts
app.get("/api/accounts", (req, res) => {
  const staff = isStaff(req.user);
  res.json({
    providers: providersView().map((p) => (staff ? p : { ...p, setupHint: p.configured ? null : "Coming soon." })),
    accounts: accounts.list(req.user.id),
  });
});

app.delete("/api/accounts/:accountId", wrap(async (req, res) => {
  if (!(await accounts.remove(req.params.accountId, req.user.id))) throw new HttpError(404, "Not found");
  res.json({ ok: true });
}));

// Browser navigates here; we redirect to the platform's consent screen.
app.get("/api/auth/:provider/start", (req, res) => {
  try {
    res.redirect(startOAuth(req.params.provider, req.user.id));
  } catch (e) {
    res.redirect(`${config.webBaseUrl}/#/accounts?error=${encodeURIComponent(e.message)}`);
  }
});

app.get("/api/auth/:provider/callback", wrap(async (req, res) => {
  const provider = req.params.provider;
  try {
    if (!providerFor(provider)) throw new PublishError("Unknown platform.");
    const linked = await finishOAuth(provider, {
      code: req.query.code, state: req.query.state, error: req.query.error || req.query.error_description,
    });
    res.redirect(`${config.webBaseUrl}/#/accounts?connected=${encodeURIComponent(linked.map((a) => a.name).join(", "))}`);
  } catch (e) {
    res.redirect(`${config.webBaseUrl}/#/accounts?error=${encodeURIComponent(e.message)}`);
  }
}));

// ---------------------------------------------------------------- publishing
app.get("/api/publish", (req, res) => {
  const projectId = isValidProjectId(req.query.projectId) ? req.query.projectId : undefined;
  res.json(publisher.list({ ownerId: req.user.id, projectId }));
});

// Body: { projectId, clipId, targets: [{ accountId, title?, description?, hashtags?, privacy?, scheduleAt?, tiktokMode? }], allowDuplicate? }
app.post("/api/publish", wrap(async (req, res) => {
  const scope = `publish:${req.user.id}`;
  const key = IdempotencyStore.readKey(req);
  const { projectId, clipId, targets, allowDuplicate, titleAngle } = req.body || {};
  const fp = IdempotencyStore.fingerprint(scope, req.body);
  const replay = idem.lookup(scope, key, fp);
  if (replay) {
    res.set("Idempotent-Replayed", "true");
    return res.status(200).json(replay);
  }
  const p = await findProject(req, projectId);
  const clip = (p.clips || []).find((c) => c.id === clipId);
  if (!clip) throw new HttpError(404, "Clip not found.");
  if (!publisher.clipFile(p.id, clip.id)) throw new HttpError(410, "This clip's video was deleted (RinDrow keeps videos for 6 days). Make it again to post it.");
  if (!Array.isArray(targets) || !targets.length || targets.length > 10) throw new HttpError(400, "Pick 1-10 accounts.");
  const features = { ...jobFeatures(p, clip), titleAngle: TITLE_ANGLES.includes(titleAngle) ? titleAngle : null };
  const created = publisher.create({ ownerId: req.user.id, projectId, clip, targets, allowDuplicate: !!allowDuplicate, sourceKey: sourceKeyOf(p), features });
  idem.remember(scope, key, fp, created);
  res.status(201).json(created);
}));

// ---------------------------------------------------------------- autopilot
// Watches a YouTube channel or playlist and turns every new upload into posts.
const autopilots = new Autopilots();
const AUTOPILOT_KEYS = ["aspect", "captionStyle", "model", "brandKitId", "hookTitle", "progressBar", "coldOpen", "pace",
  "smartCuts", "loopEnd", "creator", "cleanMetadata", "partLen", "partLabel", "watermarkMode", "watermark", "sfx", "denoise", "grade", "language", "broll", "music"];

async function autopilotUser(id) {
  if (!dbEnabled()) return null;
  return qOne(`SELECT * FROM users WHERE id = ? AND status = 'active'`, [id]);
}

async function startAutopilotProject(user, ap, run) {
  const active = store.list().filter((p) => p.ownerId === user.id && ["queued", "running"].includes(p.status)).length;
  if (active >= MAX_ACTIVE_PER_USER) return { wait: true };
  const body = { ...ap.settings, mode: ap.mode, n: Math.max(4, ap.post.perVideo * 2) };
  const options = parseOptions(body, user.plan);
  if (options.mode === "recap") throw new AutopilotError(400, "Autopilot makes clips and parts, not recaps.");
  await requireLlmForCaptions(options, { user });
  if (body.brandKitId && body.brandKitId !== "none") await applyBrandKit(options, user.id, body.brandKitId);
  enforcePlanWatermark(options, user);
  enforcePlanOverlays(options, user);
  const est = creditBreakdown({ durationSec: 0, options });
  if (Number(user.credits) < est.total) throw new AutopilotError(402, "Not enough credits for the next video.");
  const href = await validatePublicUrl(run.url);
  const id = nanoid(12);
  fs.mkdirSync(path.join(PROJECTS_DIR, id), { recursive: true });
  const project = store.create({ id, ownerId: user.id, source: { kind: "url", name: href, input: href, title: run.title || undefined },
    options: { ...options, autopilotId: ap.id }, idempotencyKey: null });
  try {
    jobs.enqueue(id);
  } catch (e) {
    store.update(id, { status: "error", error: e.message }, { immediate: true });
    return { wait: true };
  }
  persistProject(project);
  return { id };
}

async function scheduleAutopilotPosts(user, ap, p, posts) {
  let n = 0;
  for (const post of posts) {
    const clip = (p.clips || []).find((c) => c.id === post.clipId);
    if (!clip) continue;
    const targets = ap.post.accountIds.filter((id) => accounts.getOwned(id, user.id)).map((accountId) => ({
      accountId, scheduleAt: post.scheduleAt, autopilot: ap.id,
      ...(post.title ? { title: post.title, description: post.description, hashtags: post.hashtags } : (ap.post.hashtags?.length ? { hashtags: [...(clip.hashtags || []), ...ap.post.hashtags].slice(0, 12) } : {})),
      privacy: accounts.getOwned(accountId, user.id)?.platform === "youtube" ? ap.post.privacy : undefined,
      tiktokMode: "draft",
    }));
    if (!targets.length) throw new AutopilotError(400, "The channels this autopilot posts to aren't connected any more.");
    try {
      n += publisher.create({ ownerId: user.id, projectId: p.id, clip, targets, sourceKey: sourceKeyOf(p), features: jobFeatures(p, clip) }).length;
    } catch (e) {
      if (e.code !== "similar") throw e; // a near-duplicate is skipped, the rest still go out
    }
  }
  return n;
}

// "Shorts from the recap": once a recap with autoShortsLen is done, its video becomes a
// parts project (vertical, captions, a hook per part), like Make Shorts on the project page.
const recapShortsBusy = new Set();
async function startRecapShorts(p) {
  const clip = (p.clips || [])[0];
  const cleanPath = clip ? path.join(PROJECTS_DIR, p.id, "clips", `${clip.id}.clean.mp4`) : null;
  const clipPath = cleanPath && fs.existsSync(cleanPath) ? cleanPath : clip ? path.join(PROJECTS_DIR, p.id, "clips", `${clip.id}.mp4`) : null;
  const fail = (msg) => { store.update(p.id, { autoShortsError: msg }, { immediate: true }); persistProject(store.get(p.id)); };
  if (!clipPath || !fs.existsSync(clipPath)) return fail("The recap video wasn't there to cut into Shorts.");
  const user = dbEnabled() ? await autopilotUser(p.ownerId) : null;
  if (dbEnabled() && !user) return;
  const active = store.list().filter((x) => x.ownerId === p.ownerId && ["queued", "running"].includes(x.status)).length;
  if (active >= MAX_ACTIVE_PER_USER) return; // try again on the next pass
  const options = parseOptions({ mode: "parts", partLen: p.options.autoShortsLen, partLabel: false, aspect: "9:16", reframe: "auto", model: "base",
    captionStyle: p.options.captionStyle || "bold_center", watermarkMode: p.options.watermarkMode, watermark: p.options.watermark }, user?.plan || "free");
  enforcePlanWatermark(options, user);
  enforcePlanOverlays(options, user);
  if (user) {
    const est = creditBreakdown({ durationSec: clip.duration || 0, options });
    if (Number(user.credits) < est.total) return fail(`Not enough credits to make the Shorts (about ${est.total} needed). Use Make Shorts once you've added credits.`);
  }
  const id = nanoid(12);
  const copy = path.join(UPLOADS_DIR, `${id}.mp4`);
  fs.copyFileSync(clipPath, copy);
  const title = `${(clip.title || p.source?.title || "Recap").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 140)} (Shorts)`;
  fs.mkdirSync(path.join(PROJECTS_DIR, id), { recursive: true });
  const project = store.create({ id, ownerId: p.ownerId, source: { kind: "upload", name: `${title}.mp4`, input: copy, title }, options, idempotencyKey: null });
  try {
    jobs.enqueue(id);
  } catch (e) {
    store.update(id, { status: "error", error: e.message }, { immediate: true });
    return;
  }
  persistProject(project);
  store.update(p.id, { autoShortsId: id }, { immediate: true });
  persistProject(store.get(p.id));
}
async function tickRecapShorts() {
  if (process.env.DESKTOP_MODE === "1") return; // the desktop app uses Make Shorts on the project page
  for (const p of store.list()) {
    if (p.status !== "done" || p.options?.mode !== "recap" || !p.options.autoShortsLen || p.autoShortsId || p.autoShortsError) continue;
    if (Date.now() - (p.finishedAt || 0) > 2 * 24 * 3600_000 || recapShortsBusy.has(p.id)) continue;
    recapShortsBusy.add(p.id);
    try { await startRecapShorts(p); } catch (e) { console.warn(`[recap shorts] ${p.id}: ${e.message}`); } finally { recapShortsBusy.delete(p.id); }
  }
}

const autopilotDeps = {
  loadUser: autopilotUser,
  startProject: startAutopilotProject,
  getProject: (id) => (id ? store.get(id) || null : null),
  schedule: scheduleAutopilotPosts,
};

function autopilotGuard(req) {
  if (process.env.DESKTOP_MODE === "1") throw new HttpError(404, "Autopilot runs on RinDrow online.");
  if (!dbEnabled()) throw new HttpError(503, "Autopilot needs the database.");
}
const apWrap = (fn) => wrap(async (req, res) => {
  autopilotGuard(req);
  try { await fn(req, res); } catch (e) {
    if (e instanceof AutopilotError) throw new HttpError(e.status, e.message);
    throw e;
  }
});

app.get("/api/autopilots", requireUser, apWrap(async (req, res) => {
  res.json(autopilots.mine(req.user.id).map(autopilotView));
}));
app.post("/api/autopilots", requireUser, apWrap(async (req, res) => {
  const b = req.body || {};
  const settings = Object.fromEntries(AUTOPILOT_KEYS.filter((k) => b.settings?.[k] !== undefined).map((k) => [k, b.settings[k]]));
  const ap = await autopilots.create(req.user, { ...b, settings }, { accountOk: (id) => !!accounts.getOwned(id, req.user.id) });
  setImmediate(() => autopilots.tick(autopilotDeps).catch(() => {}));
  res.status(201).json(autopilotView(ap));
}));
app.patch("/api/autopilots/:id", requireUser, apWrap(async (req, res) => {
  res.json(autopilotView(autopilots.update(req.user, req.params.id, req.body || {})));
}));
app.post("/api/autopilots/:id/check", requireUser, apWrap(async (req, res) => {
  const ap = autopilots.get(req.params.id, req.user.id);
  if (!ap) throw new HttpError(404, "Autopilot not found.");
  if (Date.now() - (ap.lastManualCheck || 0) < 60_000) throw new HttpError(429, "Checked a moment ago. Try again in a minute.");
  ap.lastManualCheck = Date.now();
  ap.lastCheckAt = 0;
  await autopilots.tick(autopilotDeps);
  res.json(autopilotView(autopilots.get(req.params.id, req.user.id)));
}));
app.delete("/api/autopilots/:id", requireUser, apWrap(async (req, res) => {
  autopilots.remove(req.user, req.params.id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- generation series
// A topic list on a schedule: each slot makes one Story video, then posts it
// (or holds it for review). Generation's counterpart to channel-clipping autopilot.
const genSeries = new GenSeries();

// Start one generated Story video from the next topic. Shares the create route's
// checks (plan rules, credits, daily cap) so a series can never outspend the user.
async function startGenProject(user, s, run) {
  const active = store.list().filter((p) => p.ownerId === user.id && ["queued", "running"].includes(p.status)).length;
  if (active >= MAX_ACTIVE_PER_USER) return { wait: true };
  const g = s.settings;
  const options = parseOptions({
    mode: "story", storyTopic: run.topic, storyStyle: g.style, storyVoice: g.voice,
    storyLanguage: g.language, storyMinutes: g.minutes, aspect: g.aspect, captionStyle: g.captionStyle,
    music: g.music, watermarkMode: g.watermarkMode, watermark: g.watermark,
  }, user.plan);
  await requireLlmForCaptions(options, { user });
  if (g.brandKitId) await applyBrandKit(options, user.id, g.brandKitId);
  enforcePlanWatermark(options, user);
  enforcePlanOverlays(options, user);
  const est = creditBreakdown({ durationSec: 0, options });
  if (Number(user.credits) < est.total) throw new GenSeriesError(402, "Not enough credits for the next video.");
  await assertDailyCap(user, est.total);
  const title = (options.story.topic || "Story video").slice(0, 120);
  const id = nanoid(12);
  fs.mkdirSync(path.join(PROJECTS_DIR, id), { recursive: true });
  const project = store.create({ id, ownerId: user.id, source: { kind: "story", name: title, title },
    options: { ...options, seriesId: s.id }, idempotencyKey: null });
  try {
    jobs.enqueue(id);
  } catch (e) {
    store.update(id, { status: "error", error: e.message }, { immediate: true });
    return { wait: true };
  }
  persistProject(project);
  return { id };
}

// Post the finished series video (its single clip) to each chosen channel.
async function scheduleGenSeriesPosts(user, s, p, _run) {
  const clip = (p.clips || [])[0];
  if (!clip) throw new GenSeriesError(400, "That video has no clip to post.");
  const targets = s.post.accountIds.filter((id) => accounts.getOwned(id, user.id)).map((accountId) => ({
    accountId, scheduleAt: Date.now(), series: { id: s.id },
    ...(s.post.hashtags?.length ? { hashtags: [...(clip.hashtags || []), ...s.post.hashtags].slice(0, 12) } : {}),
    privacy: accounts.getOwned(accountId, user.id)?.platform === "youtube" ? s.post.privacy : undefined,
    tiktokMode: "draft",
  }));
  if (!targets.length) throw new GenSeriesError(400, "The channels this series posts to aren't connected any more.");
  try {
    return publisher.create({ ownerId: user.id, projectId: p.id, clip, targets, sourceKey: sourceKeyOf(p), features: jobFeatures(p, clip) }).length;
  } catch (e) {
    if (e.code === "similar") return 0; // a near-duplicate is skipped
    throw e;
  }
}

const genSeriesDeps = {
  loadUser: autopilotUser,
  startProject: startGenProject,
  getProject: (id) => (id ? store.get(id) || null : null),
  schedule: scheduleGenSeriesPosts,
};

const gsWrap = (fn) => wrap(async (req, res) => {
  autopilotGuard(req); // same gate: online only, needs the database
  try { await fn(req, res); } catch (e) {
    if (e instanceof GenSeriesError) throw new HttpError(e.status, e.message);
    throw e;
  }
});

app.get("/api/gen-series", requireUser, gsWrap(async (req, res) => {
  res.json(genSeries.mine(req.user.id).map(genSeriesView));
}));
app.post("/api/gen-series", requireUser, gsWrap(async (req, res) => {
  const s = genSeries.create(req.user, req.body || {}, { accountOk: (id) => !!accounts.getOwned(id, req.user.id) });
  setImmediate(() => genSeries.tick(genSeriesDeps).catch(() => {}));
  res.status(201).json(genSeriesView(s));
}));
app.patch("/api/gen-series/:id", requireUser, gsWrap(async (req, res) => {
  res.json(genSeriesView(genSeries.update(req.user, req.params.id, req.body || {})));
}));
app.post("/api/gen-series/:id/runs/:runId/approve", requireUser, gsWrap(async (req, res) => {
  const approve = req.body?.approve !== false;
  res.json(await genSeries.approveRun(req.user, req.params.id, req.params.runId, genSeriesDeps, approve));
}));
app.delete("/api/gen-series/:id", requireUser, gsWrap(async (req, res) => {
  genSeries.remove(req.user, req.params.id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- results
// How the clip was made, saved on each post so Results can compare what works.
function jobFeatures(p, clip) {
  const o = p?.options || {};
  return {
    mode: ["parts", "recap", "story"].includes(o.mode) ? o.mode : "clips",
    captionStyle: o.captionStyle || null, captions: o.burnCaptions !== false,
    coldOpen: !!o.coldOpen, pace: !!o.pace, hookTitle: o.hookTitle !== false, loopEnd: !!o.loopEnd,
    broll: o.mode === "recap" ? null : (["light", "more"].includes(o.broll) ? o.broll : "off"),
    duration: clip?.duration ?? null, aspect: clip?.aspect || o.aspect || null,
  };
}

const resultsRefreshAt = new Map();
function postsOf(userId) {
  return publisher.jobs.filter((j) => j.ownerId === userId && ["published", "scheduled_remote", "inbox"].includes(j.status)).map((j) => {
    const v = postView(j);
    if (!v.features) v.features = jobFeatures(store.get(j.projectId), { duration: j.duration, aspect: j.aspect });
    return v;
  }).sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
}
app.get("/api/results", requireUser, wrap(async (req, res) => {
  const tz = Math.max(-840, Math.min(840, parseInt(req.query.tz, 10) || 0));
  const posts = postsOf(req.user.id);
  const youtube = accounts.list(req.user.id).filter((a) => a.platform === "youtube");
  const watchTime = youtube.some((a) => String(accounts.tokens(accounts.get(a.id))?.scope || "").includes("yt-analytics"));
  const lane = loadLane(req.user.id);
  const report = analyseResults(posts, { tzOffsetMin: tz, lane: lane.lane ? lane : null });
  res.json({
    posts: posts.slice(0, 200), ...report, settings: settingsFrom(report.recommend),
    youtubeConnected: youtube.length > 0, watchTime, lastRefresh: Math.max(0, ...posts.map((p) => p.statsAt || 0)) || null,
  });
}));
app.post("/api/results/refresh", requireUser, wrap(async (req, res) => {
  if (Date.now() - (resultsRefreshAt.get(req.user.id) || 0) < 10 * 60_000) throw new HttpError(429, "Numbers were refreshed a few minutes ago. YouTube updates them every few hours.");
  resultsRefreshAt.set(req.user.id, Date.now());
  res.json(await refreshStats({ publisher, ownerId: req.user.id, force: true }));
}));

// Same source video, whichever project it came through (links only; uploads match by words).
const sourceKeyOf = (p) => (p.source?.kind === "url" ? String(p.source.input || p.source.name || "").replace(/[?&](t|si|feature)=[^&]*/g, "") : null);

// --- Series calendar: schedule every part of a project, one per day (or chosen cadence).
function seriesPlanFor(p, b) {
  const clips = (p.clips || []).filter((c) => c.status !== "failed");
  try {
    return planSeries({
      clips, start: Number(new Date(b.start)), everyHours: Number(b.everyHours) || 24,
      baseTitle: b.baseTitle ?? p.source?.title ?? "", description: b.description || "",
      hashtags: Array.isArray(b.hashtags) ? b.hashtags : [], timeZone: typeof b.timeZone === "string" ? b.timeZone.slice(0, 64) : undefined,
    });
  } catch (e) {
    throw new HttpError(400, e.message);
  }
}

app.post("/api/publish/series/preview", wrap(async (req, res) => {
  const p = await findProject(req, req.body?.projectId);
  res.json(seriesPlanFor(p, req.body || {}));
}));

app.post("/api/publish/series", wrap(async (req, res) => {
  const b = req.body || {};
  const p = await findProject(req, b.projectId);
  const ids = Array.isArray(b.accountIds) ? [...new Set(b.accountIds.map(String))] : [];
  if (!ids.length || ids.length > 5) throw new HttpError(400, "Pick 1-5 channels.");
  const plan = seriesPlanFor(p, b);
  if (plan.some((step) => !publisher.clipFile(p.id, step.clipId))) throw new HttpError(410, "Some parts' videos were deleted (RinDrow keeps videos for 6 days). Make them again to schedule the series.");
  const seriesId = `ser_${crypto.randomBytes(6).toString("hex")}`;
  const created = [];
  try {
    for (const step of plan) {
      const clip = p.clips.find((c) => c.id === step.clipId);
      const targets = ids.map((accountId) => ({
        accountId, title: step.title, description: step.description, hashtags: step.hashtags,
        scheduleAt: step.scheduleAt, privacy: b.privacy?.[accounts.getOwned(accountId, req.user.id)?.platform] || undefined,
        tiktokMode: b.tiktokMode === "direct" ? "direct" : "draft",
        series: { id: seriesId, part: step.part, total: step.total },
      }));
      created.push(...publisher.create({ ownerId: req.user.id, projectId: p.id, clip, targets, sourceKey: sourceKeyOf(p), allowDuplicate: !!b.allowDuplicate, features: jobFeatures(p, clip) }));
    }
  } catch (e) {
    publisher.cancelSeries(seriesId, req.user.id); // all or nothing
    throw new HttpError(400, e.message);
  }
  res.status(201).json({ seriesId, jobs: created });
}));

app.post("/api/publish/series/:seriesId/cancel", wrap(async (req, res) => {
  res.json(publisher.cancelSeries(String(req.params.seriesId), req.user.id));
}));

app.get("/api/publish/preview", wrap(async (req, res) => {
  const p = await findProject(req, req.query.projectId);
  const clip = (p.clips || []).find((c) => c.id === req.query.clipId);
  if (!clip) throw new HttpError(404, "Clip not found.");
  const platforms = ["youtube", "tiktok", "instagram", "facebook"];
  res.json(Object.fromEntries(platforms.map((pl) => [pl, composeText(pl, clip, clip)])));
}));

app.post("/api/publish/:jobId/cancel", wrap(async (req, res) => {
  const j = publisher.cancel(req.params.jobId, req.user.id);
  if (!j) throw new HttpError(404, "Not found");
  res.json(publisher.view(j));
}));

app.post("/api/publish/:jobId/claim", wrap(async (req, res) => {
  let j;
  try { j = publisher.setClaim(req.params.jobId, req.user.id, req.body || {}); } catch (e) { throw new HttpError(e.status || 400, e.message); }
  if (!j) throw new HttpError(404, "Not found");
  res.json(publisher.view(j));
}));

// Fair-use report for a recap: what it did with the film, a transformation score and a dispute draft.
app.get("/api/projects/:id/fair-use", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
  if (p.options?.mode !== "recap") throw new HttpError(404, "Fair-use reports are made for movie recaps.");
  const f = path.join(PROJECTS_DIR, p.id, "recap", "fair_use.json");
  // Recaps made before reports existed: measure them now from the saved edit (no AI, instant).
  if (!fs.existsSync(f) && fs.existsSync(path.join(PROJECTS_DIR, p.id, "recap", "cuts.json"))) {
    await new Promise((resolve) => {
      const child = spawn(PYTHON_BIN, ["-m", "reelforge", "fair-use", path.join(PROJECTS_DIR, p.id)], {
        cwd: ENGINE_DIR, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      });
      const timer = setTimeout(() => child.kill(), 30_000);
      child.on("close", () => { clearTimeout(timer); resolve(); });
      child.on("error", () => { clearTimeout(timer); resolve(); });
    });
  }
  if (!fs.existsSync(f)) throw new HttpError(404, "This recap was made before fair-use reports. Make a new recap to get one.");
  res.set("Cache-Control", "no-store").json(JSON.parse(fs.readFileSync(f, "utf8")));
}));

app.post("/api/publish/:jobId/retry", wrap(async (req, res) => {
  const j = publisher.retry(req.params.jobId, req.user.id);
  if (!j) throw new HttpError(404, "Not found");
  res.json(publisher.view(j));
}));

// ---------------------------------------------------------------- live updates
// One stream per browser tab, scoped to the signed-in user. Carries project
// summaries + publish jobs; with ?project=<id> also that project's full view.
app.get("/api/events", wrap(async (req, res) => {
  const me = req.actorId;
  if (!me) {
    // A visitor with nothing yet: keep a quiet stream open rather than 401,
    // which would make the browser's EventSource reconnect every few seconds.
    openStream(req, res);
    return;
  }
  const wanted = isValidProjectId(req.query.project) ? req.query.project : null;
  let detail = wanted ? store.get(wanted) || (await loadProject(wanted)) : null;
  if (detail && detail.ownerId !== me) detail = null;
  const stream = openStream(req, res);
  if (detail) stream.send("detail", projectView(detail));
  const pushSummary = throttle((p) => stream.send("project", summaryView(p)), 500);
  const pushDetail = throttle((p) => stream.send("detail", projectView(p)), 250);
  const onProject = (p) => {
    if (p.ownerId !== me) return;
    pushSummary(p);
    if (detail && p.id === detail.id) pushDetail(p);
  };
  const onRemoved = (p) => p.ownerId === me && stream.send("removed", { id: p.id });
  const onPublish = (j) => j.ownerId === me && stream.send("publish", j);
  store.on("change", onProject);
  store.on("removed", onRemoved);
  publisher.on("change", onPublish);
  stream.onClose(() => {
    store.off("change", onProject);
    store.off("removed", onRemoved);
    publisher.off("change", onPublish);
  });
}));

// ---------------------------------------------------------------- admin
const adminOnly = requireRole("superadmin", "staff");

app.get("/api/admin/waitlist", adminOnly, wrap(async (req, res) => {
  const search = String(req.query.q || "").trim().slice(0, 120);
  const status = String(req.query.status || "all");
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const size = 25;
  const validStatus = ["waiting", "contacted", "invited", "converted", "unsubscribed"].includes(status);
  const where = [search ? "(email LIKE ? OR name LIKE ?)" : "", validStatus ? "status = ?" : ""].filter(Boolean);
  const args = [...(search ? [`%${search}%`, `%${search}%`] : []), ...(validStatus ? [status] : [])];
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const entries = await q(`SELECT id, email, name, source, created_at, status, notes, last_contacted_at, user_id, bonus_granted_at
    FROM waitlist ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...args, size, (page - 1) * size]);
  const count = await qOne(`SELECT COUNT(*) total FROM waitlist ${clause}`, args);
  const counts = await qOne(`SELECT COUNT(*) total, SUM(status <> 'unsubscribed') active,
    SUM(user_id IS NOT NULL) linked FROM waitlist`);
  res.json({ entries, total: Number(count.total), page, pageSize: size,
    counts: { total: Number(counts.total), active: Number(counts.active || 0), linked: Number(counts.linked || 0) } });
}));

app.patch("/api/admin/waitlist/:id", adminOnly, wrap(async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "Invalid waitlist entry.");
  const { status, notes } = req.body || {};
  const allowed = ["waiting", "contacted", "invited", "converted", "unsubscribed"];
  if (!allowed.includes(status)) throw new HttpError(400, "Choose a valid waitlist status.");
  if (typeof notes !== "string" || notes.length > 2000) throw new HttpError(400, "Notes must be 2,000 characters or less.");
  const now = Date.now();
  const result = await q(`UPDATE waitlist SET status = ?, notes = ?,
    last_contacted_at = IF(? IN ('contacted','invited'), ?, last_contacted_at), updated_at = ?, updated_by = ? WHERE id = ?`,
  [status, notes.trim() || null, status, now, now, req.user.id, id]);
  if (!result.affectedRows) throw new HttpError(404, "Waitlist entry not found.");
  const entry = await qOne(`SELECT id, email, name, source, created_at, status, notes, last_contacted_at, user_id, bonus_granted_at FROM waitlist WHERE id = ?`, [id]);
  res.json({ entry });
}));

app.delete("/api/admin/waitlist/:id", adminOnly, wrap(async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "Invalid waitlist entry.");
  const result = await q(`DELETE FROM waitlist WHERE id = ?`, [id]);
  if (!result.affectedRows) throw new HttpError(404, "Waitlist entry not found.");
  res.json({ ok: true });
}));

app.get("/api/admin/waitlist.csv", adminOnly, wrap(async (_req, res) => {
  const rows = await q(`SELECT email, name, source, consent_at, created_at, status, last_contacted_at, user_id, bonus_granted_at FROM waitlist WHERE status <> 'unsubscribed' ORDER BY created_at DESC`);
  const cell = (v) => {
    let value = String(v ?? "");
    if (/^[\s]*[=+\-@]/.test(value)) value = `'${value}`; // prevent spreadsheet formula execution
    return `"${value.replace(/"/g, '""')}"`;
  };
  const csv = [["email", "name", "source", "consent_at", "joined_at", "status", "last_contacted_at", "account_id", "creator_bonus_at"],
    ...rows.map((r) => [r.email, r.name, r.source, r.consent_at, r.created_at, r.status, r.last_contacted_at, r.user_id, r.bonus_granted_at])]
    .map((row) => row.map(cell).join(",")).join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=RinDrow-waitlist.csv");
  res.send(`\uFEFF${csv}`);
}));

app.get("/api/admin/analytics", adminOnly, wrap(async (req, res) => {
  const allowedDays = new Set([7, 30, 90, 365]);
  const asked = Number.parseInt(req.query.days, 10) || 30;
  const days = allowedDays.has(asked) ? asked : 30;
  const since = Date.now() - days * 864e5;
  const events = await qOne(`SELECT
    SUM(event_name = 'page_view') pageViews,
    COUNT(DISTINCT CASE WHEN event_name = 'page_view' THEN visitor_id END) visitors,
    SUM(event_name IN ('click','download_click')) clicks,
    SUM(event_name = 'download_click') downloadClicks,
    COUNT(DISTINCT CASE WHEN user_id IS NOT NULL THEN user_id END) activeAccounts
    FROM product_events WHERE created_at >= ?`, [since]);
  const daily = await q(`SELECT DATE_FORMAT(FROM_UNIXTIME(created_at / 1000), '%Y-%m-%d') day,
    SUM(event_name = 'page_view') pageViews,
    COUNT(DISTINCT CASE WHEN event_name = 'page_view' THEN visitor_id END) visitors,
    SUM(event_name IN ('click','download_click')) clicks,
    SUM(event_name = 'download_click') downloadClicks
    FROM product_events WHERE created_at >= ? GROUP BY day ORDER BY day`, [since]);
  const topPages = await q(`SELECT page_path path, COUNT(*) views FROM product_events
    WHERE event_name = 'page_view' AND created_at >= ? GROUP BY page_path ORDER BY views DESC LIMIT 12`, [since]);
  const topClicks = await q(`SELECT event_label label, COUNT(*) clicks FROM product_events
    WHERE event_name IN ('click','download_click') AND event_label IS NOT NULL AND created_at >= ?
    GROUP BY event_label ORDER BY clicks DESC LIMIT 12`, [since]);
  const sources = await q(`SELECT COALESCE(NULLIF(source, ''), 'direct') source, COUNT(*) views FROM product_events
    WHERE event_name = 'page_view' AND created_at >= ? GROUP BY source ORDER BY views DESC LIMIT 12`, [since]);
  const surfaces = await q(`SELECT surface,
    SUM(event_name = 'page_view') pageViews,
    COUNT(DISTINCT CASE WHEN event_name = 'page_view' THEN visitor_id END) visitors,
    SUM(event_name IN ('click','download_click')) clicks,
    SUM(event_name = 'download_click') downloadClicks,
    COUNT(DISTINCT CASE WHEN user_id IS NOT NULL THEN user_id END) activeAccounts
    FROM product_events WHERE created_at >= ? GROUP BY surface`, [since]);
  const [newUsers, projects, published, plans] = await Promise.all([
    qOne(`SELECT COUNT(*) total FROM users WHERE created_at >= ?`, [since]),
    qOne(`SELECT COUNT(*) total, SUM(status = 'done') completed FROM projects WHERE created_at >= ?`, [since]),
    qOne(`SELECT COUNT(*) total, SUM(status IN ('published','done','success')) completed FROM publish_jobs WHERE created_at >= ?`, [since]),
    q(`SELECT plan, COUNT(*) total FROM users GROUP BY plan`),
  ]);
  const number = (v) => Number(v || 0);
  res.json({ days, since, summary: {
    pageViews: number(events.pageViews), visitors: number(events.visitors), clicks: number(events.clicks),
    downloadClicks: number(events.downloadClicks), activeAccounts: number(events.activeAccounts),
    newUsers: number(newUsers.total), projects: number(projects.total), completedProjects: number(projects.completed),
    publishJobs: number(published.total), published: number(published.completed),
  }, daily: daily.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "day" ? v : number(v)]))),
  topPages: topPages.map((r) => ({ ...r, views: number(r.views) })),
  topClicks: topClicks.map((r) => ({ ...r, clicks: number(r.clicks) })),
  sources: sources.map((r) => ({ ...r, views: number(r.views) })),
  surfaces: Object.fromEntries(surfaces.map((r) => [r.surface, {
    pageViews: number(r.pageViews), visitors: number(r.visitors), clicks: number(r.clicks),
    downloadClicks: number(r.downloadClicks), activeAccounts: number(r.activeAccounts),
  }])),
  plans: Object.fromEntries(plans.map((r) => [r.plan, number(r.total)])) });
}));

app.get("/api/admin/stats", adminOnly, wrap(async (_req, res) => {
  const users = await qOne(`SELECT COUNT(*) total, SUM(status = 'suspended') suspended,
      SUM(created_at > ?) last7 FROM users`, [Date.now() - 7 * 864e5]);
  const plans = await q(`SELECT plan, COUNT(*) n FROM users GROUP BY plan`);
  const all = store.list();
  res.json({
    users: { total: Number(users.total), suspended: Number(users.suspended || 0), newLast7Days: Number(users.last7 || 0) },
    plans: Object.fromEntries(plans.map((r) => [r.plan, Number(r.n)])),
    projects: {
      total: all.length,
      active: all.filter((p) => ["queued", "running"].includes(p.status)).length,
      guest: all.filter((p) => isGuestId(p.ownerId)).length,
    },
    queue: jobs.stats,
    connectedAccounts: accounts.byId.size,
  });
}));

app.get("/api/admin/users", adminOnly, wrap(async (req, res) => {
  const search = String(req.query.q || "").trim().slice(0, 100);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const size = 25;
  const where = search ? `WHERE email LIKE ? OR name LIKE ?` : "";
  const args = search ? [`%${search}%`, `%${search}%`] : [];
  const rows = await q(`SELECT * FROM users ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...args, size, (page - 1) * size]);
  const total = await qOne(`SELECT COUNT(*) n FROM users ${where}`, args);
  const projectCounts = {};
  for (const p of store.list()) projectCounts[p.ownerId] = (projectCounts[p.ownerId] || 0) + 1;
  res.json({
    users: rows.map((u) => ({ ...userView(u), projects: projectCounts[u.id] || 0, accounts: accounts.list(u.id).length })),
    total: Number(total.n), page, pageSize: size,
  });
}));

app.patch("/api/admin/users/:id", adminOnly, wrap(async (req, res) => {
  const target = await qOne(`SELECT * FROM users WHERE id = ?`, [req.params.id]);
  if (!target) throw new HttpError(404, "User not found.");
  const { plan, status, role, credits, desktopCredits, addCredits, addDesktopCredits } = req.body || {};
  const sets = [];
  const args = [];
  if (plan !== undefined) {
    if (!PLANS[plan]) throw new HttpError(400, "Unknown plan.");
    sets.push("plan = ?, credits = GREATEST(credits, ?), desktop_credits = GREATEST(desktop_credits, ?)");
    args.push(plan, PLANS[plan].credits, PLANS[plan].desktopCredits);
  }
  if (status !== undefined) {
    if (!["active", "suspended"].includes(status)) throw new HttpError(400, "Unknown status.");
    if (target.id === req.user.id) throw new HttpError(400, "You can't suspend yourself.");
    if (target.role === "superadmin" && req.user.role !== "superadmin") throw new HttpError(403, "Only a super admin can do that.");
    sets.push("status = ?"); args.push(status);
  }
  if (role !== undefined) {
    if (req.user.role !== "superadmin") throw new HttpError(403, "Only a super admin can change roles.");
    if (!ROLES.includes(role)) throw new HttpError(400, "Unknown role.");
    if (target.id === req.user.id) throw new HttpError(400, "You can't change your own role.");
    sets.push("role = ?"); args.push(role);
  }
  if (credits !== undefined) {
    const n = parseInt(credits, 10);
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw new HttpError(400, "Credits must be a positive number.");
    sets.push("credits = ?"); args.push(n);
  }
  if (desktopCredits !== undefined) {
    const n = parseInt(desktopCredits, 10);
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw new HttpError(400, "Credits must be a positive number.");
    sets.push("desktop_credits = ?"); args.push(n);
  }
  // Top-ups add to what the user already has (never below zero, capped).
  for (const [value, col] of [[addCredits, "credits"], [addDesktopCredits, "desktop_credits"]]) {
    if (value === undefined) continue;
    const n = parseInt(value, 10);
    if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 1_000_000) throw new HttpError(400, "Enter an amount between 1 and 1,000,000.");
    sets.push(`${col} = LEAST(10000000, GREATEST(0, COALESCE(${col}, 0) + ?))`); args.push(n);
  }
  if (!sets.length) throw new HttpError(400, "Nothing to change.");
  await q(`UPDATE users SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`, [...args, Date.now(), target.id]);
  if (status === "suspended") await endAllSessions(target.id); // locked out immediately
  res.json({ user: userView(await qOne(`SELECT * FROM users WHERE id = ?`, [target.id])) });
}));

// Platform keys (developer apps) + AI key. Super admin only; secrets are
// never sent back to the browser, only a masked tail.
app.get("/api/admin/settings", requireRole("superadmin"), (_req, res) => {
  res.json({
    settings: settingsView(),
    redirects: {
      google: `${config.webBaseUrl}/api/auth/google/callback`,
      youtube: redirectUri("youtube"),
      tiktok: redirectUri("tiktok"),
      meta: redirectUri("meta"),
      stripeWebhook: `${config.publicBaseUrl}/api/billing/webhook`,
    },
  });
});

app.put("/api/admin/settings", requireRole("superadmin"), wrap(async (req, res) => {
  try {
    await updateSettings(req.body || {}, req.user.id);
  } catch (e) {
    throw new HttpError(400, e.message);
  }
  res.json({ settings: settingsView() });
}));

// ---------------------------------------------------------------- static web (production)
if (fs.existsSync(path.join(WEB_DIST, "index.html"))) {
  // /podcast-clips -> podcast-clips.html; "/" is the app (hash routes after it).
  app.use(express.static(WEB_DIST, { index: false, maxAge: "1h", extensions: ["html"] }));
  const seoRoutes = new Set((() => {
    try { return JSON.parse(fs.readFileSync(path.join(WEB_DIST, "seo-routes.json"), "utf-8")); } catch { return []; }
  })());
  const notFoundPage = path.join(WEB_DIST, "404.html");
  app.get(/^\/(?!api\/).*/, (req, res) => {
    const p = req.path.replace(/\/+$/, "") || "/";
    if (p === "/" || seoRoutes.has(p) || !seoRoutes.size) return res.sendFile(path.join(WEB_DIST, p === "/" ? "index.html" : `${p.slice(1)}.html`), (err) => err && res.sendFile(path.join(WEB_DIST, "index.html")));
    if (fs.existsSync(notFoundPage)) return res.status(404).sendFile(notFoundPage);
    res.status(404).sendFile(path.join(WEB_DIST, "index.html"));
  });
}

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

if (process.env.DESKTOP_MODE === "1") {
  store.on("change", settleDesktopProject);
}

// ---------------------------------------------------------------- errors
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  let status = err.status || 500;
  let message = err.message || "Something went wrong.";
  if (err instanceof multer.MulterError) {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    if (err.code === "LIMIT_FILE_SIZE") message = `That file is larger than ${config.maxUploadMb} MB.`;
  } else if (err instanceof UrlRejected) status = 400;
  else if (err instanceof IdempotencyConflict) status = 422;
  else if (err instanceof QueueFull) status = 429;
  else if (err instanceof AuthError) status = err.status;
  else if (err instanceof ProductError) status = err.status;
  else if (err instanceof PublishError) status = err.status && err.status < 500 ? 400 : 502;
  if (req.file?.path && status >= 400) fs.rmSync(req.file.path, { force: true });
  if (status >= 500) console.error(`[api] ${req.method} ${req.path}:`, err);
  res.status(status).json({
    error: status >= 500 && !config.debugErrors && !(err instanceof PublishError) ? "Internal server error." : message,
    ...(err.code && status < 500 && typeof err.code === "string" ? { code: err.code } : {}),
  });
});

// ---------------------------------------------------------------- guests
// Hand a guest's projects to the account they just created / logged into.
function claimProjects(guestId, userId) {
  let n = 0;
  for (const p of store.list()) {
    if (p.ownerId === guestId) {
      store.update(p.id, { ownerId: userId }, { immediate: true });
      persistProject(store.get(p.id));
      n += 1;
    }
  }
  if (n) console.log(`[auth] moved ${n} guest project(s) into account ${userId}`);
  return n;
}

// Unclaimed guest projects are deleted after the guest TTL (media is large).
function purgeGuestProjects() {
  const cutoff = Date.now() - GUEST_TTL;
  for (const p of store.list()) {
    if (isGuestId(p.ownerId) && p.createdAt < cutoff) {
      jobs.cancel(p.id);
      deleteProjectFiles(p);
    }
  }
}

function purgeOldProductEvents() {
  const cutoff = Date.now() - 400 * 864e5;
  q(`DELETE FROM product_events WHERE created_at < ?`, [cutoff])
    .catch((e) => console.warn(`[analytics] retention cleanup failed: ${e.message}`));
}

// ---------------------------------------------------------------- boot
// Projects created before accounts existed belong to the first super admin.
function claimLegacyProjects(ownerId) {
  let n = 0;
  for (const p of store.list()) {
    if (!p.ownerId) {
      store.update(p.id, { ownerId }, { immediate: true });
      persistProject(p);
      n += 1;
    }
  }
  if (n) console.log(`[boot] assigned ${n} earlier project(s) to the first admin`);
}

try {
  await initDb();
  await initReferralTables();
} catch (e) {
  if (process.env.DESKTOP_MODE === "1") {
    console.warn(`[db] MySQL offline: ${e.message} (desktop mode: running in standalone local mode)`);
  } else {
    console.error(`\n[db] Can't connect to MySQL: ${e.message}`);
    console.error("     RinDrow needs MySQL for accounts. Check MYSQL_* in apps/api/.env and that MySQL is running.\n");
    process.exit(1);
  }
}
await loadSettings();
const restored = store.loadFromDisk();
// A restart (a deploy, a crash, a code change in dev) no longer loses running jobs: they
// carry on from the engine's cache. Twice at most per run, so a job that keeps crashing the
// server can't loop, and only jobs from the last 6 hours.
// Jobs that stopped only because the AI was busy try again by themselves (jobs.js busyRetry).
function tickBusyRetries() {
  if (process.env.DESKTOP_MODE === "1") return;
  const now = Date.now();
  for (const p of store.list()) {
    if (p.status !== "error" || !p.retryAt || p.retryAt > now || jobs.isActive(p.id)) continue;
    if (p.source?.kind === "upload" && !fs.existsSync(p.source.input)) { store.update(p.id, { retryAt: null }); continue; }
    const tries = p.autoRetries || 0;
    store.resetForRun(p.id, p.job === "rerender" ? "rerender" : "run", { auto: true });
    store.update(p.id, { autoRetries: tries });
    store.addLog(p.id, "Trying again now");
    try { jobs.enqueue(p.id); } catch (e) { console.warn("[busy retry]", p.id, e.message); }
  }
}
function resumeInterrupted() {
  if (process.env.DESKTOP_MODE === "1") return;
  for (const id of store.interruptedNow || []) {
    const p = store.get(id);
    if (!p || !p.interrupted || (p.autoResumes || 0) >= 2 || Date.now() - (p.updatedAt || 0) > 6 * 3600_000) continue;
    if (p.source?.kind === "upload" && !fs.existsSync(p.source.input)) continue;
    store.resetForRun(id, p.job === "rerender" ? "rerender" : "run", { auto: true });
    store.update(id, { autoResumes: (p.autoResumes || 0) + 1 });
    store.addLog(id, "Carrying on after a server restart");
    try { jobs.enqueue(id); } catch (e) { console.warn("[resume]", id, e.message); }
  }
}
const nAccounts = dbEnabled() ? await accounts.load() : 0;
const nJobs = dbEnabled() ? await publisher.load() : 0;
const firstAdmin = dbEnabled() ? await qOne(`SELECT id FROM users WHERE role = 'superadmin' ORDER BY created_at LIMIT 1`) : null;
if (firstAdmin) claimLegacyProjects(firstAdmin.id);
if (dbEnabled()) publisher.start();
if (dbEnabled()) {
  purgeExpiredSessions();
  purgeGuestProjects();
  purgeOldProductEvents();
  setInterval(purgeExpiredSessions, 6 * 60 * 60 * 1000).unref();
  setInterval(purgeGuestProjects, 60 * 60 * 1000).unref();
  setInterval(purgeOldProductEvents, 24 * 60 * 60 * 1000).unref();
  if (process.env.DESKTOP_MODE !== "1") setInterval(() => refreshStats({ publisher }).catch((e) => console.warn("[results]", e.message)), 2 * 60 * 60_000).unref();
  if (process.env.DESKTOP_MODE !== "1") setInterval(() => autopilots.tick(autopilotDeps).catch((e) => console.warn("[autopilot]", e.message)), 60_000).unref();
  if (process.env.DESKTOP_MODE !== "1") setInterval(() => genSeries.tick(genSeriesDeps).catch((e) => console.warn("[gen-series]", e.message)), 60_000).unref();
}

try { recoverExplainers(); } catch (e) { console.warn("[explainers] recover:", e.message); }
try { resumeInterrupted(); } catch (e) { console.warn("[resume]", e.message); }
setInterval(() => { try { tickBusyRetries(); } catch (e) { console.warn("[busy retry]", e.message); } }, 20_000).unref();
setTimeout(runPurge, 2 * 60_000).unref();
setInterval(runPurge, 60 * 60_000).unref();
setInterval(() => tickRecapShorts().catch((e) => console.warn("[recap shorts]", e.message)), 30_000).unref();
const server = app.listen(config.port, config.host, () => {
  const users = "accounts enabled";
  console.log(`RinDrow API ${VERSION} on http://${config.host}:${config.port}  (python: ${PYTHON_BIN})`);
  console.log(`  ${users} · restored ${restored} project(s), ${nAccounts} connected account(s), ${nJobs} publish job(s)`);
  console.log(`  ${config.maxConcurrentJobs} worker(s) · LLM ${llmConfigured() ? "on" : "off"} · max ${MAX_ACTIVE_PER_USER} active job(s) per user`);
  if (!firstAdmin) console.log("  No users yet: the first person to sign up becomes the super admin.");
  console.log(`  admin portal: ${config.webBaseUrl}/#/${config.adminPath}${config.adminPath === "admin" ? "  (set ADMIN_PATH in .env to hide it)" : ""}`);
  if (!process.env.TOKEN_ENCRYPTION_KEY) {
    console.warn("  NOTE: TOKEN_ENCRYPTION_KEY is not set; using data/.token.key. Set it before going to production.");
  }
});
server.requestTimeout = 0; // large uploads can take longer than the 5-minute default

function shutdown(sig) {
  console.log(`\n${sig}: stopping workers…`);
  jobs.shutdown();
  publisher.stop();
  store.flushAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
let crashes = [];
function survive(kind, err) {
  console.error(`[${kind}]`, err?.stack || err);
  crashes = crashes.filter((t) => Date.now() - t < 60_000).concat(Date.now());
  if (crashes.length > 20) { // something is badly wrong: stop cleanly; jobs resume on the next start
    console.error("Too many errors in a minute: stopping.");
    shutdown("errors");
  }
}
process.on("unhandledRejection", (err) => survive("unhandled rejection", err));
process.on("uncaughtException", (err) => survive("uncaught exception", err));
server.headersTimeout = 60_000; // a client must send its headers within a minute (slow-connection attacks)
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
