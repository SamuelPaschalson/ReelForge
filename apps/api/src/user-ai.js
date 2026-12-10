import { q, qOne } from "./db.js";
import { decrypt, encrypt } from "./crypto.js";
import { getSetting } from "./settings.js";

const providers = new Set(["anthropic", "gemini"]);
const desktopConfigs = new Map();

export function setDesktopAiConfig(userId, cfg) {
  if (!userId) return;
  if (!cfg) desktopConfigs.delete(userId);
  else desktopConfigs.set(userId, {
    preferred: providers.has(cfg.preferred) ? cfg.preferred : "anthropic",
    keys: { anthropic: cfg.keys?.anthropic || null, gemini: cfg.keys?.gemini || null, elevenlabs: cfg.keys?.elevenlabs || null },
    adminKeys: { anthropic: null, gemini: null },
  });
}

function open(blob) {
  if (!blob) return null;
  try { return decrypt(blob); } catch { return null; }
}

export async function userAiConfig(userId) {
  if (process.env.DESKTOP_MODE === "1") return desktopConfigs.get(userId) || { preferred: "anthropic", keys: { anthropic: null, gemini: null }, adminKeys: { anthropic: null, gemini: null } };
  let row = null;
  try { if (userId) row = await qOne("SELECT * FROM user_ai_keys WHERE user_id = ?", [userId]); } catch { /* standalone desktop mode has no account database */ }
  const userKeys = { anthropic: open(row?.anthropic_enc), gemini: open(row?.gemini_enc), elevenlabs: open(row?.elevenlabs_enc) };
  const adminKeys = {
    anthropic: getSetting("ANTHROPIC_API_KEY") || null,
    gemini: getSetting("GEMINI_API_KEY") || null,
  };
  const preferred = providers.has(row?.preferred) ? row.preferred : (adminKeys.anthropic ? "anthropic" : "gemini");
  return { preferred, keys: userKeys, adminKeys };
}

export async function aiKeyStatus(userId) {
  const cfg = await userAiConfig(userId);
  return {
    preferred: cfg.preferred,
    active: activeProvider(cfg),
    providers: Object.fromEntries([...providers].map((p) => [p, {
      configured: !!(cfg.keys[p] || cfg.adminKeys[p]),
      personal: !!cfg.keys[p],
      managed: !cfg.keys[p] && !!cfg.adminKeys[p],
    }])),
    voice: { elevenlabs: !!cfg.keys.elevenlabs },
  };
}

export async function updateUserAiKeys(userId, body = {}) {
  const current = await qOne("SELECT * FROM user_ai_keys WHERE user_id = ?", [userId]);
  const next = {
    anthropic_enc: current?.anthropic_enc || null,
    gemini_enc: current?.gemini_enc || null,
    elevenlabs_enc: current?.elevenlabs_enc || null,
    preferred: current?.preferred || "anthropic",
  };
  for (const provider of providers) {
    const keyName = provider === "anthropic" ? "anthropicKey" : "geminiKey";
    if (!Object.hasOwn(body, keyName)) continue;
    const value = body[keyName];
    if (value === null || value === "") {
      next[`${provider}_enc`] = null;
      continue;
    }
    if (typeof value !== "string" || value.length < 16 || value.length > 512 || /\s/.test(value)) {
      throw Object.assign(new Error(`Enter a valid ${provider === "anthropic" ? "Anthropic" : "Gemini"} API key.`), { status: 400 });
    }
    next[`${provider}_enc`] = encrypt(value);
  }
  if (Object.hasOwn(body, "elevenlabsKey")) {
    const value = body.elevenlabsKey;
    if (value === null || value === "") next.elevenlabs_enc = null;
    else if (typeof value !== "string" || value.length < 16 || value.length > 512 || /\s/.test(value)) {
      throw Object.assign(new Error("Enter a valid ElevenLabs API key."), { status: 400 });
    } else next.elevenlabs_enc = encrypt(value);
  }
  if (Object.hasOwn(body, "preferred")) {
    if (!providers.has(body.preferred)) throw Object.assign(new Error("Choose Anthropic or Gemini."), { status: 400 });
    next.preferred = body.preferred;
  }
  const now = Date.now();
  await q(`INSERT INTO user_ai_keys (user_id, anthropic_enc, gemini_enc, elevenlabs_enc, preferred, updated_at)
    VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE anthropic_enc = VALUES(anthropic_enc),
    gemini_enc = VALUES(gemini_enc), elevenlabs_enc = VALUES(elevenlabs_enc), preferred = VALUES(preferred), updated_at = VALUES(updated_at)`,
  [userId, next.anthropic_enc, next.gemini_enc, next.elevenlabs_enc, next.preferred, now]);
  return aiKeyStatus(userId);
}

const keyFor = (cfg, p) => cfg.keys?.[p] || cfg.adminKeys?.[p] || "";
const modelFor = (p) => (p === "gemini" ? (process.env.REELFORGE_GEMINI_MODEL || "gemini-flash-latest") : (process.env.REELFORGE_CLAUDE_MODEL || "claude-haiku-5-5"));
const engineName = (p) => (p === "gemini" ? "gemini" : "claude");

// The provider a job really uses: the user's choice when it has a key (theirs or
// ours), otherwise whichever provider does. null when no AI key exists at all.
export function activeProvider(cfg) {
  if (keyFor(cfg, cfg.preferred)) return cfg.preferred;
  return [...providers].find((p) => keyFor(cfg, p)) || null;
}

// The user's ElevenLabs voices (their own key), for the narrator picker.
export async function elevenLabsVoices(cfg) {
  const key = cfg.keys?.elevenlabs;
  if (!key) return [];
  const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(15_000) });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error("ElevenLabs refused your key. Check it in Settings."), { status: 400 });
  if (!r.ok) throw Object.assign(new Error("Could not load your ElevenLabs voices right now."), { status: 502 });
  const data = await r.json().catch(() => ({}));
  return (data.voices || []).filter((v) => /^[A-Za-z0-9]{8,40}$/.test(v.voice_id || "")).slice(0, 200).map((v) => ({
    id: `el:${v.voice_id}`,
    name: String(v.name || "Voice").slice(0, 60),
    detail: [v.labels?.accent, v.labels?.gender, v.labels?.description || v.labels?.use_case].filter(Boolean).join(", ").slice(0, 80),
    preview: typeof v.preview_url === "string" && v.preview_url.startsWith("https://") ? v.preview_url : null,
  }));
}

export const aiAvailable = (cfg) => !!activeProvider(cfg);

// Engine env: the active provider first, and the other one (when it has a key)
// as a backup the engine switches to if the first fails mid-job.
export function engineAiEnv(cfg) {
  const provider = activeProvider(cfg) || cfg.preferred;
  const backup = [...providers].find((p) => p !== provider && keyFor(cfg, p)) || "";
  return {
    REELFORGE_LLM_PROVIDER: engineName(provider),
    REELFORGE_LLM_MODEL: modelFor(provider),
    REELFORGE_LLM_FALLBACK: backup ? engineName(backup) : "",
    REELFORGE_LLM_FALLBACK_MODEL: backup ? modelFor(backup) : "",
    ANTHROPIC_API_KEY: keyFor(cfg, "anthropic"),
    GEMINI_API_KEY: keyFor(cfg, "gemini"),
    ELEVENLABS_API_KEY: cfg.keys?.elevenlabs || "",   // the user's own only
  };
}
