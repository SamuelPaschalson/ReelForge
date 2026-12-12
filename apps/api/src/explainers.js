// Explainer videos (pilot). A user's topic becomes an animated explainer made
// by the video-explainer skill on Claude Managed Agents, billed to the user's
// own Anthropic key. Security notes:
//   * Signed-in accounts only, with their own key (admins may test with ours).
//   * The engine child gets a minimal environment: no database password,
//     encryption key or other server secret, only the user's key.
//   * One running explainer per user, a daily cap, a global concurrency cap.
//   * Cancel stops the cloud session too (the engine sends an interrupt).
//   * Only the re-encoded MP4 is ever served, to its owner.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_DIR, ENGINE_DIR, PYTHON_BIN } from "./paths.js";
import { getSetting } from "./settings.js";
import { userAiConfig } from "./user-ai.js";
import { dbEnabled, q, qOne } from "./db.js";

export const EXPLAINER_DIR = path.join(DATA_DIR, "explainers");
const CACHE_FILE = path.join(DATA_DIR, "explainer-setup.json"); // per-key IDs, no secrets
const ID_RE = /^ex_[a-z0-9]{16}$/;
const MAX_TOPIC = 12000;
const PER_DAY = Math.max(1, parseInt(process.env.EXPLAINERS_PER_DAY, 10) || 5);
const MAX_RUNNING = Math.max(1, parseInt(process.env.EXPLAINERS_MAX_RUNNING, 10) || 3);
const BUDGETS = [2, 3, 5];
const OPTIONS = {
  aspect: ["9:16", "16:9", "1:1"],
  style: ["default", "paper", "blueprint", "objects"],
  audience: ["general", "eli5", "technical"],
};

export class ExplainerError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const running = new Map(); // id -> child process
const dirOf = (id) => path.join(EXPLAINER_DIR, id);
const metaPath = (id) => path.join(dirOf(id), "meta.json");

function readMeta(id) {
  if (!ID_RE.test(id)) return null;
  try { return JSON.parse(fs.readFileSync(metaPath(id), "utf8")); } catch { return null; }
}
function writeMeta(m) {
  fs.mkdirSync(dirOf(m.id), { recursive: true });
  const tmp = `${metaPath(m.id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(m));
  fs.renameSync(tmp, metaPath(m.id));
}
function patchMeta(id, patch) {
  const m = readMeta(id);
  if (!m) return null;
  const next = { ...m, ...patch, updatedAt: Date.now() };
  writeMeta(next);
  return next;
}

export const view = (m) => m && ({
  id: m.id, title: m.title, status: m.status, message: m.message || "", error: m.error || null,
  charged: m.charged || 0, refunded: !!m.refunded,
  options: m.options, createdAt: m.createdAt, finishedAt: m.finishedAt || null,
  steps: (m.steps || []).slice(-12).map((s) => s.text), note: m.status === "running" ? (m.note || "") : "",
  hasVideo: m.status === "done",
});

function listAll() {
  if (!fs.existsSync(EXPLAINER_DIR)) return [];
  return fs.readdirSync(EXPLAINER_DIR).filter((d) => ID_RE.test(d)).map(readMeta).filter(Boolean);
}
export const listFor = (userId) => listAll().filter((m) => m.ownerId === userId).sort((a, b) => b.createdAt - a.createdAt);

// The owner's own material, for "Try again" and "Make another like this".
export function topicFor(user, id) {
  getFor(user, id);
  try { return fs.readFileSync(path.join(dirOf(id), "topic.txt"), "utf8"); } catch { return ""; }
}

export function getFor(user, id) {
  const m = readMeta(id);
  if (!m || m.ownerId !== user.id) throw new ExplainerError(404, "Explainer not found.");
  return m;
}

// Admin switches (Admin > Platforms & keys > Explainer videos). Two ways to pay,
// each on or off: users' own AI keys, and RinDrow's key paid with credits.
const flag = (name, dflt) => (getSetting(name) || dflt).toLowerCase() === "on";
// Gemini explainers run in our own Docker sandbox (engine/sandbox/Dockerfile);
// offered only when the image is installed. Checked at most once a minute.
const SANDBOX_IMAGE = process.env.REELFORGE_EXPLAINER_IMAGE || "rindrow-explainer:1";
let sandboxCache = { at: 0, ok: false };
export function sandboxReady() {
  if (Date.now() - sandboxCache.at < 60_000) return sandboxCache.ok;
  let ok = false;
  try { ok = spawnSync("docker", ["image", "inspect", SANDBOX_IMAGE], { stdio: "ignore", timeout: 15_000, windowsHide: true }).status === 0; } catch { ok = false; }
  sandboxCache = { at: Date.now(), ok };
  return ok;
}

// Usable keys by provider. Claude runs on Managed Agents; Gemini needs the sandbox.
function usable(keys) {
  return {
    anthropic: keys?.anthropic || null,
    gemini: keys?.gemini && sandboxReady() ? keys.gemini : null,
  };
}
// The user's Preferred AI first, then the other one.
const order = (preferred) => (preferred === "gemini" ? ["gemini", "anthropic"] : ["anthropic", "gemini"]);

export function payModes() {
  const admin = usable({ anthropic: getSetting("ANTHROPIC_API_KEY"), gemini: getSetting("GEMINI_API_KEY") });
  const managedKey = !!(admin.anthropic || admin.gemini);
  return {
    own: flag("EXPLAINER_OWN_KEY", "on"),
    credits: flag("EXPLAINER_MANAGED", "off") && managedKey,
    cost: Math.max(1, parseInt(getSetting("EXPLAINER_CREDITS"), 10) || 200),
    cap: Math.min(25, Math.max(0.5, Number(getSetting("EXPLAINER_MANAGED_CAP")) || 3)),
  };
}

// Who may use it: "admins" (default) or "everyone", and at least one way to pay is on.
export function canUse(user) {
  if (!user || user.isGuest) return false;
  const access = (getSetting("EXPLAINER_ACCESS") || "admins").toLowerCase();
  const allowed = access === "everyone" || ["superadmin", "staff"].includes(user.role);
  const m = payModes();
  return allowed && (m.own || m.credits);
}

// What the page needs to show the right choices.
export async function clientInfo(user) {
  if (!canUse(user)) return false;
  const m = payModes();
  const ai = await userAiConfig(user.id);
  const own = usable(ai.keys);
  return { own: m.own, credits: m.credits, cost: m.cost, hasOwnKey: m.own && !!(own.anthropic || own.gemini) };
}

// Decide how this run is paid: { key, payWith }.
async function resolvePayment(user, wanted, style) {
  const m = payModes();
  const ai = await userAiConfig(user.id);
  const choose = (keys) => {
    // Object stories run our own pipeline (no sandbox) and need Gemini for the pictures.
    const u = style === "objects" ? { anthropic: null, gemini: keys?.gemini || null } : usable(keys);
    const provider = order(ai.preferred).find((p) => u[p]);
    return provider ? { key: u[provider], provider } : null;
  };
  const own = m.own ? choose(ai.keys) : null;
  const managed = m.credits ? choose({ anthropic: getSetting("ANTHROPIC_API_KEY"), gemini: getSetting("GEMINI_API_KEY") }) : null;
  let pick;
  if (wanted === "credits") pick = managed ? "credits" : own ? "own" : null;
  else if (wanted === "own") pick = own ? "own" : managed ? "credits" : null;
  else pick = own ? "own" : managed ? "credits" : null;
  if (pick === "own") return { ...own, payWith: "own" };
  if (pick === "credits") return { ...managed, payWith: "credits" };
  if (style === "objects") throw new ExplainerError(400, "Object stories need a Gemini key for the pictures. Add one in Account settings (AI providers).");
  throw new ExplainerError(400, m.own
    ? "Connect your AI account in Account settings (AI providers) to make explainers."
    : "Explainers aren't available right now.");
}

// Credits: taken when the run starts (only if the balance covers it), given back
// if the run fails, is canceled, or the server restarts mid-run.
async function chargeCredits(user, id, amount) {
  if (!dbEnabled()) return 0;
  const r = await q(`UPDATE users SET credits = credits - ?, updated_at = ? WHERE id = ? AND credits >= ?`, [amount, Date.now(), user.id, amount]);
  if (!r?.affectedRows) throw new ExplainerError(402, `An explainer uses ${amount.toLocaleString()} credits. Top up or upgrade your plan to make one.`);
  const row = await qOne(`SELECT credits FROM users WHERE id = ?`, [user.id]);
  await q(`INSERT INTO credit_transactions (user_id, project_id, amount, reason, balance_after, created_at) VALUES (?,?,?,?,?,?)`,
    [user.id, id, -amount, "explainer", Number(row?.credits ?? 0), Date.now()]);
  return amount;
}
async function refundCredits(meta) {
  if (!meta?.charged || meta.refunded || !dbEnabled()) return;
  try {
    patchMeta(meta.id, { refunded: true }); // mark first so a retry can never refund twice
    await q(`UPDATE users SET credits = credits + ?, updated_at = ? WHERE id = ?`, [meta.charged, Date.now(), meta.ownerId]);
    const row = await qOne(`SELECT credits FROM users WHERE id = ?`, [meta.ownerId]);
    await q(`INSERT INTO credit_transactions (user_id, project_id, amount, reason, balance_after, created_at) VALUES (?,?,?,?,?,?)`,
      [meta.ownerId, meta.id, meta.charged, "explainer_refund", Number(row?.credits ?? 0), Date.now()]);
  } catch (e) { console.warn(`[explainers] refund ${meta.id}: ${e.message}`); }
}

export async function createExplainer(user, body = {}) {
  if (!canUse(user)) throw new ExplainerError(403, "Explainers aren't available on your account right now.");
  const topic = String(body.topic || "").replace(/\u0000/g, "").trim();
  if (topic.length < 10) throw new ExplainerError(400, "Describe the topic in at least a sentence.");
  if (topic.length > MAX_TOPIC) throw new ExplainerError(400, `Keep the material under ${MAX_TOPIC.toLocaleString()} characters.`);
  const options = {};
  for (const [k, allowed] of Object.entries(OPTIONS)) {
    const v = body[k] ?? allowed[0];
    if (!allowed.includes(v)) throw new ExplainerError(400, `Unsupported ${k}.`);
    options[k] = v;
  }
  const { key, payWith, provider } = await resolvePayment(user, body.payWith, options.style);
  options.payWith = payWith;
  options.provider = provider;
  if (payWith === "own") {
    const budget = Number(body.budget ?? 3);
    if (!BUDGETS.includes(budget)) throw new ExplainerError(400, "Pick a spending limit.");
    options.budget = budget;
  } else {
    options.budget = payModes().cap; // RinDrow's money: the admin's cap, not the user's choice
  }

  const mine = listFor(user.id);
  if (mine.some((m) => m.status === "running" || m.status === "queued")) throw new ExplainerError(429, "You already have an explainer in progress. Wait for it to finish.");
  const today = mine.filter((m) => Date.now() - m.createdAt < 24 * 3600_000).length;
  if (today >= PER_DAY) throw new ExplainerError(429, `You can make ${PER_DAY} explainers a day during the pilot.`);
  if (running.size >= MAX_RUNNING) throw new ExplainerError(429, "The explainer studio is busy. Try again in a few minutes.");
  const id = `ex_${crypto.randomBytes(8).toString("hex")}`;
  const charged = payWith === "credits" ? await chargeCredits(user, id, payModes().cost) : 0;
  const title = topic.split(/\r?\n/)[0].slice(0, 90);
  const meta = { id, ownerId: user.id, title, status: "running", message: "Starting", options, charged, createdAt: Date.now(), steps: [] };
  writeMeta(meta);
  fs.writeFileSync(path.join(dirOf(id), "topic.txt"), topic, { encoding: "utf8", mode: 0o600 });
  start(meta, key);
  return meta;
}

// Only what Python and FFmpeg need to run, plus the user's key. Nothing else
// from the server's environment reaches this process.
function childEnv(key, provider) {
  const pass = ["PATH", "Path", "SYSTEMROOT", "SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE",
    "LOCALAPPDATA", "APPDATA", "LANG", "LC_ALL", "REELFORGE_FFMPEG", "REELFORGE_FFPROBE", "REELFORGE_EXPLAINER_MODEL",
    "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"];
  const env = {};
  for (const k of pass) if (process.env[k]) env[k] = process.env[k];
  const keyVar = provider === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY";
  // DOCKER_HOST and friends let the engine reach Docker for the Gemini sandbox.
  for (const k of ["DOCKER_HOST", "DOCKER_CONFIG", "DOCKER_CERT_PATH", "DOCKER_TLS_VERIFY", "REELFORGE_EXPLAINER_IMAGE", "REELFORGE_EXPLAINER_GEMINI_MODEL", "ProgramFiles", "ProgramData"]) {
    if (process.env[k]) env[k] = process.env[k];
  }
  return { ...env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8", [keyVar]: key };
}

function start(meta, key) {
  const dir = dirOf(meta.id);
  const { aspect, style, audience, budget, provider = "anthropic" } = meta.options;
  const child = spawn(PYTHON_BIN, ["-m", "reelforge", "explainer", "--out-dir", dir, "--topic-file", path.join(dir, "topic.txt"),
    "--cache", CACHE_FILE, "--aspect", aspect, "--style", style, "--audience", audience, "--budget", String(budget), "--max-minutes", "40",
    "--provider", provider === "gemini" ? "gemini" : "claude"], {
    cwd: ENGINE_DIR, env: childEnv(key, provider), windowsHide: true,
  });
  running.set(meta.id, child);
  let errText = "";
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      const m = line.match(/^PROGRESS explainer: (.{1,240})/);
      if (!m) continue;
      if (m[1].startsWith("session ")) { patchMeta(meta.id, { sessionId: m[1].slice(8, 80) }); continue; }
      if (m[1].startsWith("note: ")) { patchMeta(meta.id, { note: m[1].slice(6, 170) }); continue; }
      const cur = readMeta(meta.id);
      if (cur) patchMeta(meta.id, { message: m[1], steps: [...(cur.steps || []), { t: Date.now(), text: m[1] }].slice(-40) });
    }
  });
  child.stderr.on("data", (d) => { errText = (errText + d.toString("utf8")).slice(-4000); });
  child.on("close", (code) => {
    running.delete(meta.id);
    const done = code === 0 && fs.existsSync(path.join(dir, "explainer.mp4"));
    let errLine = errText.split(/\r?\n/).reverse().find((l) => l.startsWith("ERROR:"));
    // Safety net: never show raw API output (JSON, request IDs, tracebacks) to users.
    if (errLine && /request_id|\{'type'|"type":|Traceback|Error code: \d/.test(errLine)) {
      errLine = /credit balance/i.test(errLine)
        ? "ERROR: Your connected AI account has no balance left. Add funds in your AI provider's billing settings, then press Try again."
        : "ERROR: The explainer couldn't be made. Try again.";
    }
    const canceled = fs.existsSync(path.join(dir, "cancel"));
    patchMeta(meta.id, done
      ? { status: "done", message: "Ready", finishedAt: Date.now() }
      : { status: canceled ? "canceled" : "error", message: "", finishedAt: Date.now(),
          error: canceled ? "Canceled." : (errLine ? errLine.slice(6).trim().slice(0, 300) : "The explainer couldn't be made. Try again.") });
    if (!done) refundCredits(readMeta(meta.id));
    try { fs.rmSync(path.join(dir, "agent-output.bin"), { force: true }); } catch { /* ignore */ }
  });
}

export function cancelExplainer(user, id) {
  const m = getFor(user, id);
  if (m.status !== "running") return m;
  fs.writeFileSync(path.join(dirOf(id), "cancel"), "1");
  // The engine interrupts the cloud session on its next poll; force-stop if it hangs.
  const child = running.get(id);
  if (child) setTimeout(() => {
    if (!running.has(id)) return;
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  }, 60_000).unref();
  return patchMeta(id, { message: "Stopping" });
}

export function deleteExplainer(user, id) {
  const m = getFor(user, id);
  if (m.status === "running") throw new ExplainerError(409, "Cancel it first.");
  fs.rmSync(dirOf(id), { recursive: true, force: true });
}

export function videoPath(user, id) {
  const m = getFor(user, id);
  const file = path.join(dirOf(id), "explainer.mp4");
  if (m.status !== "done") throw new ExplainerError(404, "No video yet.");
  if (!fs.existsSync(file)) throw new ExplainerError(410, "This video was deleted (RinDrow keeps videos for 6 days). Make it again from the same topic.");
  return { file, title: m.title };
}

// After a restart, nothing is running any more.
export function recoverExplainers() {
  for (const m of listAll()) {
    if (m.status === "running" || m.status === "queued") {
      refundCredits(patchMeta(m.id, { status: "error", message: "", error: "The server restarted while this was being made. Try again.", finishedAt: Date.now() }));
    }
  }
}
