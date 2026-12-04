// Central configuration. Everything is optional; defaults are safe for a local,
// single-user install (bound to 127.0.0.1, one engine job at a time).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(__dirname, "..");

// Load apps/api/.env if present (Node >= 20.12 has a built-in loader).
const envFile = path.join(API_ROOT, ".env");
if (fs.existsSync(envFile) && typeof process.loadEnvFile === "function") {
  try { process.loadEnvFile(envFile); } catch (e) { console.warn(`[config] .env not loaded: ${e.message}`); }
}

const int = (v, d) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);
const bool = (v, d = false) => (v == null || v === "" ? d : /^(1|true|yes|on)$/i.test(String(v)));
const list = (v, d) => (v ? String(v).split(",").map((s) => s.trim()).filter(Boolean) : d);

const port = int(process.env.PORT, 3001);

// settings.js registers a resolver once the DB is loaded (avoids an import cycle).
let resolver = (name) => process.env[name] || null;
export function setSettingsResolver(fn) {
  resolver = fn;
}
const resolve = (name) => resolver(name) || null;

export const config = {
  port,
  host: process.env.HOST || "127.0.0.1",
  // Where browsers / OAuth providers reach this API (used for OAuth redirect URIs).
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/$/, ""),
  // Where to send the user back after an OAuth flow.
  webBaseUrl: (process.env.WEB_BASE_URL || "http://localhost:5173").replace(/\/$/, ""),
  corsOrigins: list(process.env.CORS_ORIGINS, ["http://localhost:5173", "http://127.0.0.1:5173"]),

  maxConcurrentJobs: Math.max(1, int(process.env.MAX_CONCURRENT_JOBS, 1)),
  maxQueuedJobs: Math.max(1, int(process.env.MAX_QUEUED_JOBS, 20)),
  maxUploadMb: Math.max(1, int(process.env.MAX_UPLOAD_MB, 2048)),
  allowPrivateUrls: bool(process.env.ALLOW_PRIVATE_URLS),
  // Secret path of the admin portal + admin login page (change at will).
  adminPath: (() => {
    const raw = String(process.env.ADMIN_PATH || "admin").trim().replace(/^\/+|\/+$/g, "");
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(raw)) {
      console.warn("[config] ADMIN_PATH must be 3-64 letters, digits, - or _. Falling back to 'admin'.");
      return "admin";
    }
    return raw;
  })(),
  debugErrors: bool(process.env.DEBUG_ERRORS),

  publish: {
    tokenKey: process.env.TOKEN_ENCRYPTION_KEY || null,
    maxAttempts: Math.max(1, int(process.env.PUBLISH_MAX_ATTEMPTS, 5)),
    tickMs: Math.max(1000, int(process.env.PUBLISH_TICK_MS, 10000)),
  },
  // Google sign-in (login with Google; separate from YouTube publishing).
  google: {
    get clientId() { return resolve("GOOGLE_CLIENT_ID"); },
    get clientSecret() { return resolve("GOOGLE_CLIENT_SECRET"); },
  },
  // Platform keys: admin Settings (encrypted in the DB) first, then .env.
  // YouTube uses the same Google OAuth client, so fall back to GOOGLE_* when
  // the dedicated YOUTUBE_* vars aren't set (enable the youtube.upload scope).
  youtube: {
    get clientId() { return resolve("YOUTUBE_CLIENT_ID") || resolve("GOOGLE_CLIENT_ID"); },
    get clientSecret() { return resolve("YOUTUBE_CLIENT_SECRET") || resolve("GOOGLE_CLIENT_SECRET"); },
  },
  tiktok: {
    get clientKey() { return resolve("TIKTOK_CLIENT_KEY"); },
    get clientSecret() { return resolve("TIKTOK_CLIENT_SECRET"); },
  },
  meta: {
    get appId() { return resolve("META_APP_ID"); },
    get appSecret() { return resolve("META_APP_SECRET"); },
    get graphVersion() { return resolve("META_GRAPH_VERSION") || "v23.0"; },
  },
};

export const ASPECTS = new Set(["9:16", "4:5", "1:1", "16:9", "original"]);
export const CAPTION_STYLES = new Set(["bold_center", "karaoke", "clean_lower", "boxed", "bold_yellow", "neon", "minimal", "impact"]);
// Speech models (faster-whisper / CTranslate2, int8 on CPU). large-v3-turbo and
// distil-large-v3.5 are multilingual, near-large-v3 quality, far faster and
// lighter than "medium" — the right "best" tier for a small (2 GB) VPS.
export const MODELS = new Set([
  "tiny", "tiny.en", "base", "base.en", "small", "small.en",
  "medium", "large-v3", "large-v3-turbo", "distil-large-v3.5",
]);
export const REFRAME_MODES = new Set(["auto", "crop", "fit", "split", "smart"]);
export const SMART_LAYOUTS = new Set(["auto", "solo", "duo", "reaction", "context", "trio"]);
// Subtitle / caption translation targets (mirror of engine/reelforge/translate.py).
export const LANGUAGES = {
  en: "English", es: "Spanish", fr: "French", de: "German", pt: "Portuguese (Brazil)",
  it: "Italian", nl: "Dutch", pl: "Polish", tr: "Turkish", ru: "Russian",
  uk: "Ukrainian", ar: "Arabic", hi: "Hindi", bn: "Bengali", ur: "Urdu",
  id: "Indonesian", vi: "Vietnamese", th: "Thai", ja: "Japanese", ko: "Korean",
  zh: "Chinese (Simplified)", sw: "Swahili", yo: "Yoruba", ha: "Hausa", ig: "Igbo",
  am: "Amharic", fil: "Filipino",
};
export const isLanguage = (v) => typeof v === "string" && Object.prototype.hasOwnProperty.call(LANGUAGES, v);
export const MEDIA_EXTS = new Set([
  ".mp4", ".mov", ".mkv", ".webm", ".m4v", ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg",
]);

export function isLocalHost(host) {
  return ["127.0.0.1", "localhost", "::1"].includes(host);
}
