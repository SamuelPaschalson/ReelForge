// Admin-managed platform settings (developer app keys, AI key), stored
// encrypted in MySQL and cached in memory. Users never see these: they only
// click "Connect". Environment variables remain a fallback (and win nothing:
// a value saved in Settings overrides the .env value).
import { q, dbEnabled } from "./db.js";
import { decrypt, encrypt } from "./crypto.js";
import { setSettingsResolver } from "./config.js";

// name -> { label, secret, group, help }
export const SETTING_DEFS = {
  GOOGLE_CLIENT_ID:      { group: "google", label: "OAuth client ID", secret: false },
  GOOGLE_CLIENT_SECRET:  { group: "google", label: "OAuth client secret", secret: true },
  YOUTUBE_CLIENT_ID:     { group: "youtube", label: "OAuth client ID", secret: false },
  YOUTUBE_CLIENT_SECRET: { group: "youtube", label: "OAuth client secret", secret: true },
  TIKTOK_CLIENT_KEY:     { group: "tiktok", label: "Client key", secret: false },
  TIKTOK_CLIENT_SECRET:  { group: "tiktok", label: "Client secret", secret: true },
  META_APP_ID:           { group: "meta", label: "App ID", secret: false },
  META_APP_SECRET:       { group: "meta", label: "App secret", secret: true },
  META_GRAPH_VERSION:    { group: "meta", label: "Graph API version", secret: false, placeholder: "v23.0" },
  ANTHROPIC_API_KEY:     { group: "ai", label: "Anthropic API key", secret: true },
  GEMINI_API_KEY:        { group: "gemini", label: "Gemini API key", secret: true },
  DEFAULT_SIGNUP_PLAN:   { group: "plans", label: "Default plan for new sign-ups", secret: false, placeholder: "free" },
  // YouTube link downloads: get past the "confirm you're not a bot" block on
  // server IPs. Cookies are a full cookies.txt paste (large, multiline).
  YTDLP_COOKIES:         { group: "ytdlp", label: "YouTube cookies (cookies.txt)", secret: true, multiline: true, maxLen: 40000 },
  YTDLP_PROXY:           { group: "ytdlp", label: "Residential proxy URL (optional)", secret: true, placeholder: "http://user:pass@host:port" },
  YTDLP_PLAYER_CLIENT:   { group: "ytdlp", label: "Player client override (optional)", secret: false, placeholder: "default,android,web_safari,tv" },
  // "on" = free plans and guests always export with the RinDrow watermark.
  // Off (unset) by default: everyone picks their own watermark, or none.
  STRIPE_SECRET_KEY:     { group: "stripe", label: "Secret key", secret: true, placeholder: "sk_live_..." },
  STRIPE_WEBHOOK_SECRET: { group: "stripe", label: "Webhook signing secret", secret: true, placeholder: "whsec_..." },
  STRIPE_PRICE_CREATOR:  { group: "stripe", label: "Creator plan price ID", secret: false, placeholder: "price_..." },
  STRIPE_PRICE_PRO:      { group: "stripe", label: "Pro plan price ID", secret: false, placeholder: "price_..." },
};

const cache = new Map();

export async function loadSettings() {
  cache.clear();
  if (!dbEnabled()) {
    setSettingsResolver((name) => getSetting(name));
    return;
  }
  for (const row of await q(`SELECT name, value_enc FROM settings`)) {
    try {
      cache.set(row.name, decrypt(row.value_enc));
    } catch (e) {
      console.warn(`[settings] could not decrypt ${row.name} (was TOKEN_ENCRYPTION_KEY changed?): ${e.message}`);
    }
  }
  setSettingsResolver((name) => getSetting(name));
}

export function getSetting(name) {
  const v = cache.get(name);
  if (v != null && v !== "") return v;
  return process.env[name] || null;
}

export function settingSource(name) {
  if (cache.get(name)) return "saved";
  if (process.env[name]) return "env";
  return null;
}

const mask = (v) => (v.length <= 8 ? "••••••••" : `${"•".repeat(8)}${v.slice(-4)}`);

// Safe view for the admin UI: secrets are never sent back, only a masked tail.
export function settingsView() {
  return Object.entries(SETTING_DEFS).map(([name, def]) => {
    const v = getSetting(name);
    return {
      name, ...def,
      set: !!v,
      source: settingSource(name),
      value: v && !def.secret ? v : null,
      masked: v && def.secret ? mask(String(v)) : null,
    };
  });
}

// patch: { NAME: "value" | "" (clear) }. Unknown names are rejected.
export async function updateSettings(patch, userId) {
  const now = Date.now();
  for (const [name, raw] of Object.entries(patch || {})) {
    const def = SETTING_DEFS[name];
    if (!def) throw new Error(`Unknown setting ${name}`);
    const value = String(raw ?? "").trim();
    if (value.length > (def.maxLen || 4000)) throw new Error(`${name} is too long`);
    // A cookies.txt must actually carry youtube.com cookies, or the download
    // will still be blocked — reject an empty/wrong paste early.
    if (name === "YTDLP_COOKIES" && value && !/youtube\.com/i.test(value)) {
      throw new Error("That cookies.txt has no youtube.com lines. Export cookies for youtube.com (see the steps) and paste again.");
    }
    if (!value) {
      await q(`DELETE FROM settings WHERE name = ?`, [name]);
      cache.delete(name);
    } else {
      await q(
        `INSERT INTO settings (name, value_enc, updated_at, updated_by) VALUES (?,?,?,?)
         ON DUPLICATE KEY UPDATE value_enc = VALUES(value_enc), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)`,
        [name, encrypt(value), now, userId],
      );
      cache.set(name, value);
    }
  }
}
