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
  // YouTube blocks many server IPs ("Sign in to confirm you're not a bot").
  YTDLP_COOKIES:         { group: "ytdlp", label: "YouTube cookies (cookies.txt)", secret: true, multiline: true, maxLength: 40000, placeholder: "Paste the whole cookies.txt file" },
  YTDLP_PROXY:           { group: "ytdlp", label: "Residential proxy URL (optional)", secret: true, placeholder: "http://user:pass@host:port" },
  YTDLP_POT_URL:         { group: "ytdlp", label: "Proof-of-origin token helper URL (optional)", secret: false, placeholder: "http://127.0.0.1:4416" },
  YTDLP_PLAYER_CLIENT:   { group: "ytdlp", label: "Player client override (optional)", secret: false, placeholder: "default,android,web_safari,tv" },
  // B-roll: free stock footage cut into clips (either key works; both = a backup)
  PEXELS_API_KEY:        { group: "stock", label: "Pexels API key", secret: true },
  // Trend radar: YouTube Data API key (falls back to the user's connected channel)
  YOUTUBE_API_KEY:       { group: "trends", label: "YouTube Data API key", secret: true },
  PIXABAY_API_KEY:       { group: "stock", label: "Pixabay API key (backup)", secret: true },
  // Explainer videos pilot: "admins" (default) or "everyone".
  EXPLAINER_ACCESS:      { group: "explainer", label: "Who can make explainers", secret: false, placeholder: "admins" },
  EXPLAINER_OWN_KEY:     { group: "explainer", label: "Users' own AI keys", secret: false, placeholder: "on" },
  EXPLAINER_MANAGED:     { group: "explainer", label: "RinDrow key, paid with credits", secret: false, placeholder: "off" },
  EXPLAINER_CREDITS:     { group: "explainer", label: "Credits per explainer", secret: false, placeholder: "200" },
  EXPLAINER_MANAGED_CAP: { group: "explainer", label: "Spending cap per video on RinDrow's key (USD)", secret: false, placeholder: "3" },
  // Invite friends: credits rewards (on by default).
  INVITES:               { group: "invites", label: "Invite friends", secret: false, placeholder: "on" },
  INVITE_WELCOME:        { group: "invites", label: "Welcome credits for the invited friend", secret: false, placeholder: "50" },
  INVITE_REWARD_SIGNUP:  { group: "invites", label: "Credits to the inviter per friend who signs up", secret: false, placeholder: "0" },
  INVITE_REWARD_PAID:    { group: "invites", label: "Credits to the inviter per friend who pays", secret: false, placeholder: "100" },
  INVITE_MONTHLY_CAP:    { group: "invites", label: "Rewarded friends per inviter per 30 days", secret: false, placeholder: "20" },
  // Bot protection (Cloudflare Turnstile): on when both keys are set.
  TURNSTILE_SITE_KEY:    { group: "turnstile", label: "Site key", secret: false, placeholder: "0x4AAAAAAA..." },
  TURNSTILE_SECRET_KEY:  { group: "turnstile", label: "Secret key", secret: true, placeholder: "0x4AAAAAAA..." },
  DEFAULT_SIGNUP_PLAN:   { group: "plans", label: "Default plan for new sign-ups", secret: false, placeholder: "free" },
  // Spending safety: most credits one user can spend in any 24 h (0 = no cap).
  DAILY_CREDIT_CAP:      { group: "plans", label: "Daily credit cap per user (0 = off)", secret: false, placeholder: "1500" },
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
    if (!SETTING_DEFS[name]) throw new Error(`Unknown setting ${name}`);
    const value = String(raw ?? "").trim();
    if (value.length > (SETTING_DEFS[name].maxLength || 4000)) throw new Error(`${SETTING_DEFS[name].label} is too long`);
    if (name === "YTDLP_COOKIES" && value && !/youtube\.com\t/i.test(value)) {
      throw new Error("That doesn't look like a cookies.txt with YouTube cookies. Export it in Netscape format while signed in to youtube.com.");
    }
    if (["EXPLAINER_OWN_KEY", "EXPLAINER_MANAGED"].includes(name) && value && !["on", "off"].includes(value.toLowerCase())) {
      throw new Error("Use on or off.");
    }
    if (name === "INVITES" && value && !["on", "off"].includes(value.toLowerCase())) throw new Error("Use on or off.");
    if (["INVITE_WELCOME", "INVITE_REWARD_SIGNUP", "INVITE_REWARD_PAID", "INVITE_MONTHLY_CAP"].includes(name) && value && !/^\d{1,6}$/.test(value)) {
      throw new Error("Use a whole number (0 or more).");
    }
    if (name === "EXPLAINER_CREDITS" && value && !(/^\d{1,6}$/.test(value) && Number(value) >= 1)) throw new Error("Credits must be a whole number from 1.");
    if (name === "EXPLAINER_MANAGED_CAP" && value && !(Number(value) >= 0.5 && Number(value) <= 25)) throw new Error("Cap must be between 0.5 and 25 USD.");
    if (name === "EXPLAINER_ACCESS" && value && !["admins", "everyone"].includes(value.toLowerCase())) {
      throw new Error("Type admins or everyone.");
    }
    if (name === "YTDLP_PLAYER_CLIENT" && value && !/^[a-z_]+(,[a-z_]+)*$/i.test(value.replace(/\s+/g, ""))) {
      throw new Error("Use client names separated by commas, like default,android,web_safari,tv.");
    }
    if (name === "YTDLP_POT_URL" && value && !/^https?:\/\/\S+$/i.test(value)) throw new Error("Use the helper's address, like http://127.0.0.1:4416.");
    if (name === "YTDLP_PROXY" && value && !/^(https?|socks5h?):\/\/\S+$/i.test(value)) {
      throw new Error("Proxy must look like http://user:pass@host:port or socks5://host:port.");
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
