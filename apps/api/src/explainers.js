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

export const EXPLAINER_DIR = path.join(DATA_DIR, "explainers");
const CACHE_FILE = path.join(DATA_DIR, "explainer-setup.json"); // per-key IDs, no secrets
const ID_RE = /^ex_[a-z0-9]{16}$/;
const MAX_TOPIC = 12000;
const PER_DAY = Math.max(1, parseInt(process.env.EXPLAINERS_PER_DAY, 10) || 5);
const MAX_RUNNING = Math.max(1, parseInt(process.env.EXPLAINERS_MAX_RUNNING, 10) || 3);
const BUDGETS = [2, 3, 5];
const OPTIONS = {
  aspect: ["9:16", "16:9", "1:1"],
  style: ["default", "paper", "blueprint"],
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

// Who may use the pilot: "admins" (default) or "everyone", set in Admin.
export function canUse(user) {
  if (!user || user.isGuest) return false;
  const access = (getSetting("EXPLAINER_ACCESS") || "admins").toLowerCase();
  return access === "everyone" || ["superadmin", "staff"].includes(user.role);
}

async function keyFor(user) {
  const ai = await userAiConfig(user.id);
  if (ai.keys?.anthropic) return ai.keys.anthropic;
  // Only admins may run on the workspace key (testing); members bring their own.
  if (["superadmin", "staff"].includes(user.role) && ai.adminKeys?.anthropic) return ai.adminKeys.anthropic;
  return null;
}

export async function createExplainer(user, body = {}) {
  if (!canUse(user)) throw new ExplainerError(403, "Explainers are in a private pilot right now.");
  const topic = String(body.topic || "").replace(/\u0000/g, "").trim();
  if (topic.length < 10) throw new ExplainerError(400, "Describe the topic in at least a sentence.");
  if (topic.length > MAX_TOPIC) throw new ExplainerError(400, `Keep the material under ${MAX_TOPIC.toLocaleString()} characters.`);
  const options = {};
  for (const [k, allowed] of Object.entries(OPTIONS)) {
    const v = body[k] ?? allowed[0];
    if (!allowed.includes(v)) throw new ExplainerError(400, `Unsupported ${k}.`);
    options[k] = v;
  }
  const budget = Number(body.budget ?? 3);
  if (!BUDGETS.includes(budget)) throw new ExplainerError(400, "Pick a spending cap.");
  options.budget = budget;

  const mine = listFor(user.id);
  if (mine.some((m) => m.status === "running" || m.status === "queued")) throw new ExplainerError(429, "You already have an explainer in progress. Wait for it to finish.");
  const today = mine.filter((m) => Date.now() - m.createdAt < 24 * 3600_000).length;
  if (today >= PER_DAY) throw new ExplainerError(429, `You can make ${PER_DAY} explainers a day during the pilot.`);
  if (running.size >= MAX_RUNNING) throw new ExplainerError(429, "The explainer studio is busy. Try again in a few minutes.");
  const key = await keyFor(user);
  if (!key) throw new ExplainerError(400, "Connect your AI account in Account settings (AI providers) to make explainers.");

  const id = `ex_${crypto.randomBytes(8).toString("hex")}`;
  const title = topic.split(/\r?\n/)[0].slice(0, 90);
  const meta = { id, ownerId: user.id, title, status: "running", message: "Starting", options, createdAt: Date.now(), steps: [] };
  writeMeta(meta);
  fs.writeFileSync(path.join(dirOf(id), "topic.txt"), topic, { encoding: "utf8", mode: 0o600 });
  start(meta, key);
  return meta;
}

// Only what Python and FFmpeg need to run, plus the user's key. Nothing else
// from the server's environment reaches this process.
function childEnv(key) {
  const pass = ["PATH", "Path", "SYSTEMROOT", "SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE",
    "LOCALAPPDATA", "APPDATA", "LANG", "LC_ALL", "REELFORGE_FFMPEG", "REELFORGE_FFPROBE", "REELFORGE_EXPLAINER_MODEL",
    "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"];
  const env = {};
  for (const k of pass) if (process.env[k]) env[k] = process.env[k];
  return { ...env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8", ANTHROPIC_API_KEY: key };
}

function start(meta, key) {
  const dir = dirOf(meta.id);
  const { aspect, style, audience, budget } = meta.options;
  const child = spawn(PYTHON_BIN, ["-m", "reelforge", "explainer", "--out-dir", dir, "--topic-file", path.join(dir, "topic.txt"),
    "--cache", CACHE_FILE, "--aspect", aspect, "--style", style, "--audience", audience, "--budget", String(budget), "--max-minutes", "40"], {
    cwd: ENGINE_DIR, env: childEnv(key), windowsHide: true,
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
  if (m.status !== "done" || !fs.existsSync(file)) throw new ExplainerError(404, "No video yet.");
  return { file, title: m.title };
}

// After a restart, nothing is running any more.
export function recoverExplainers() {
  for (const m of listAll()) {
    if (m.status === "running" || m.status === "queued") {
      patchMeta(m.id, { status: "error", message: "", error: "The server restarted while this was being made. Try again.", finishedAt: Date.now() });
    }
  }
}
