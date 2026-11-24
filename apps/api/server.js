import express from "express";
import cors from "cors";
import multer from "multer";
import { nanoid } from "nanoid";
import fs from "node:fs";
import path from "node:path";

import { config, ASPECTS, CAPTION_STYLES, MODELS, REFRAME_MODES, MEDIA_EXTS, isLocalHost } from "./src/config.js";
import { DATA_DIR, ENGINE_DIR, PROJECTS_DIR, PYTHON_BIN, UPLOADS_DIR, WEB_DIST } from "./src/paths.js";
import { store, STAGES } from "./src/store.js";
import { jobs, QueueFull } from "./src/jobs.js";
import { initDb, persistProject, loadProject, loadRecent } from "./src/db.js";
import { authMiddleware, securityHeaders, validatePublicUrl, UrlRejected, isValidProjectId, CLIP_ID_RE } from "./src/security.js";
import { IdempotencyStore, IdempotencyConflict } from "./src/idempotency.js";
import { openStream, throttle } from "./src/sse.js";
import { accounts } from "./src/publish/accounts.js";
import { publisher, providersView, startOAuth, finishOAuth, providerFor, composeText } from "./src/publish/service.js";
import { PublishError } from "./src/publish/http.js";

const VERSION = "0.2.0";
const app = express();
const idem = new IdempotencyStore(DATA_DIR);

app.disable("x-powered-by");
app.set("trust proxy", "loopback");
app.use(securityHeaders);
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
  exposedHeaders: ["Idempotent-Replayed"],
}));
app.use(express.json({ limit: "200kb" }));
app.use("/api", authMiddleware);

// ---------------------------------------------------------------- helpers
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function llmConfigured() {
  if (process.env.ANTHROPIC_API_KEY) return true;
  try {
    return /^\s*ANTHROPIC_API_KEY\s*=\s*\S+/m.test(fs.readFileSync(path.join(ENGINE_DIR, ".env"), "utf-8"));
  } catch {
    return false;
  }
}

function parseOptions(body) {
  const b = body || {};
  const boolOf = (v, d) => (v === undefined || v === "" ? d : v === true || v === "true" || v === "1" || v === 1);
  return {
    aspect: ASPECTS.has(b.aspect) ? b.aspect : "9:16",
    captionStyle: CAPTION_STYLES.has(b.captionStyle) ? b.captionStyle : "bold_center",
    model: MODELS.has(b.model) ? b.model : "base",
    reframe: REFRAME_MODES.has(b.reframe) ? b.reframe : "auto",
    n: Math.min(20, Math.max(1, parseInt(b.n, 10) || 8)),
    hookTitle: boolOf(b.hookTitle, true),
    progressBar: boolOf(b.progressBar, false),
    watermark: typeof b.watermark === "string" ? b.watermark.trim().slice(0, 40) || null : null,
    instruction: typeof b.instruction === "string" ? b.instruction.trim().slice(0, 500) || null : null,
  };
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
  };
}

function projectView(p) {
  return {
    id: p.id,
    status: p.status,
    job: p.job || "run",
    source: { kind: p.source.kind, name: p.source.name, title: p.source.title || null },
    options: p.options,
    stages: STAGES.map((s) => ({ key: s, state: p.stages?.[s] || "pending" })),
    progress: p.progress ?? (p.status === "done" ? 100 : 0),
    message: p.message,
    queuePosition: jobs.position(p.id),
    totalClips: p.totalClips ?? null,
    error: p.error,
    errorDetail: p.errorDetail || null,
    interrupted: !!p.interrupted,
    nFailed: p.nFailed || 0,
    llmUsed: !!p.llmUsed,
    log: (p.log || []).slice(-60),
    createdAt: p.createdAt,
    startedAt: p.startedAt || null,
    finishedAt: p.finishedAt || null,
    clips: (p.clips || []).map((c) => clipView(p.id, c)),
  };
}

function summaryView(p) {
  const thumb = (p.clips || []).find((c) => c.hasThumb);
  return {
    id: p.id, status: p.status, name: p.source.title || p.source.name, createdAt: p.createdAt,
    nClips: (p.clips || []).length, progress: p.progress ?? 0,
    thumbUrl: thumb ? `/api/projects/${p.id}/clips/${thumb.id}/thumb?v=${thumb.version || 0}` : null,
  };
}

async function findProject(id) {
  if (!isValidProjectId(id)) throw new HttpError(404, "Not found");
  const p = store.get(id) || (await loadProject(id));
  if (!p) throw new HttpError(404, "Not found");
  return p;
}

// ---------------------------------------------------------------- uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, `${req.projectId}${path.extname(file.originalname).toLowerCase()}`),
});
const upload = multer({
  storage,
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1, fields: 20, fieldSize: 4096 },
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

// ---------------------------------------------------------------- health
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    version: VERSION,
    engine: { python: PYTHON_BIN },
    queue: jobs.stats,
    llm: llmConfigured(),
    auth: !!config.apiToken,
    publishing: providersView(),
    limits: { maxUploadMb: config.maxUploadMb },
  });
});

// ---------------------------------------------------------------- projects
// Create: multipart file upload OR { url } JSON. Honors Idempotency-Key, so a
// retried / double-submitted request returns the original project.
app.post("/api/projects", assignId, upload.single("file"), wrap(async (req, res) => {
  const key = IdempotencyStore.readKey(req);
  const body = req.body || {};
  const options = parseOptions(body);
  const fp = IdempotencyStore.fingerprint("create", {
    options, url: body.url || null, file: req.file ? [req.file.originalname, req.file.size] : null,
  });
  const replay = idem.lookup("create", key, fp);
  if (replay && store.get(replay.id)) {
    if (req.file) fs.rmSync(req.file.path, { force: true }); // duplicate upload: discard
    res.set("Idempotent-Replayed", "true");
    return res.status(200).json(replay);
  }

  let source;
  if (req.file) {
    source = { kind: "upload", name: req.file.originalname.slice(0, 200), input: req.file.path };
  } else if (body.url) {
    const href = await validatePublicUrl(body.url);
    source = { kind: "url", name: href, input: href };
  } else {
    throw new HttpError(400, "Provide a video file or a valid http(s) link.");
  }

  const id = req.projectId;
  fs.mkdirSync(path.join(PROJECTS_DIR, id), { recursive: true });
  const project = store.create({ id, source, options, idempotencyKey: key });
  try {
    jobs.enqueue(id);
  } catch (e) {
    store.update(id, { status: "error", error: e.message }, { immediate: true });
    throw new HttpError(429, e.message);
  }
  persistProject(project);
  const result = { id, status: project.status };
  idem.remember("create", key, fp, result);
  res.status(201).json(result);
}));

app.get("/api/projects", wrap(async (_req, res) => {
  const byId = new Map();
  for (const r of await loadRecent(50)) byId.set(r.id, r);
  for (const p of store.list()) byId.set(p.id, summaryView(p));
  res.json([...byId.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100));
}));

app.get("/api/projects/:id", wrap(async (req, res) => {
  res.json(projectView(await findProject(req.params.id)));
}));

// Live project view (SSE). Sends a full snapshot on connect and on every change.
app.get("/api/projects/:id/events", wrap(async (req, res) => {
  const p = await findProject(req.params.id);
  const stream = openStream(req, res);
  stream.send("project", projectView(p));
  const push = throttle((proj) => stream.send("project", projectView(proj)), 250);
  const onChange = (proj) => proj.id === p.id && push(proj);
  const onRemoved = (proj) => proj.id === p.id && stream.send("removed", { id: p.id });
  store.on("change", onChange);
  store.on("removed", onRemoved);
  stream.onClose(() => {
    store.off("change", onChange);
    store.off("removed", onRemoved);
  });
}));

app.post("/api/projects/:id/cancel", wrap(async (req, res) => {
  const p = await findProject(req.params.id);
  if (!jobs.cancel(p.id)) throw new HttpError(409, "This project isn't running.");
  res.json({ ok: true });
}));

// Retry a failed / interrupted / canceled run. The engine resumes from its
// cache (transcript, analysis, LLM scores), so this is cheap and idempotent.
app.post("/api/projects/:id/retry", wrap(async (req, res) => {
  const p = await findProject(req.params.id);
  if (jobs.isActive(p.id)) return res.json(projectView(p));
  if (!store.get(p.id)) throw new HttpError(409, "This project can't be retried.");
  if (p.source.kind === "upload" && !fs.existsSync(p.source.input)) throw new HttpError(410, "The uploaded file is gone. Start a new project.");
  store.resetForRun(p.id, p.job === "rerender" ? "rerender" : "run");
  jobs.enqueue(p.id);
  res.json(projectView(store.get(p.id)));
}));

// Re-render with new look (aspect / captions / effects), no re-transcription.
app.post("/api/projects/:id/rerender", wrap(async (req, res) => {
  const p = await findProject(req.params.id);
  if (!store.get(p.id)) throw new HttpError(409, "This project can't be re-rendered.");
  if (jobs.isActive(p.id)) throw new HttpError(409, "This project is already processing.");
  if (!fs.existsSync(path.join(PROJECTS_DIR, p.id, "candidates.json"))) {
    throw new HttpError(409, "Nothing to re-render yet. The first run hasn't selected clips.");
  }
  const merged = parseOptions({ ...p.options, ...req.body, model: p.options.model, n: p.options.n });
  store.update(p.id, { options: { ...merged, instruction: p.options.instruction } });
  store.resetForRun(p.id, "rerender");
  jobs.enqueue(p.id);
  res.json(projectView(store.get(p.id)));
}));

app.delete("/api/projects/:id", wrap(async (req, res) => {
  const p = await findProject(req.params.id);
  jobs.cancel(p.id);
  store.remove(p.id);
  // Give a just-killed process a moment to release file handles (Windows).
  setTimeout(() => {
    fs.rmSync(path.join(PROJECTS_DIR, p.id), { recursive: true, force: true });
    if (p.source?.kind === "upload" && p.source.input?.startsWith(UPLOADS_DIR)) fs.rmSync(p.source.input, { force: true });
  }, 1500);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- clip files
function clipFile(id, clipId, ext) {
  if (!isValidProjectId(id) || !CLIP_ID_RE.test(clipId)) return null;
  const file = path.join(PROJECTS_DIR, id, "clips", `${clipId}${ext}`);
  return fs.existsSync(file) ? file : null;
}

function sendClip(ext, { download = false, type } = {}) {
  return (req, res) => {
    const file = clipFile(req.params.id, req.params.clipId, ext);
    if (!file) return res.status(404).json({ error: "Not found" });
    if (type) res.type(type);
    if (download) return res.download(file, `reelforge-${req.params.id}-${req.params.clipId}${ext}`);
    res.sendFile(file, { maxAge: req.query.v ? "7d" : 0 }); // Range requests for seeking
  };
}

app.get("/api/projects/:id/clips/:clipId/video", sendClip(".mp4"));
app.get("/api/projects/:id/clips/:clipId/thumb", sendClip(".jpg"));
app.get("/api/projects/:id/clips/:clipId/download", sendClip(".mp4", { download: true }));
app.get("/api/projects/:id/clips/:clipId/srt", sendClip(".srt", { download: true, type: "application/x-subrip" }));

// ---------------------------------------------------------------- publishing
app.get("/api/accounts", (_req, res) => res.json({ providers: providersView(), accounts: accounts.list() }));

app.delete("/api/accounts/:accountId", (req, res) => {
  if (!accounts.remove(req.params.accountId)) return res.status(404).json({ error: "Not found" });
  res.json({ ok: true });
});

// Browser navigates here; we redirect to the platform's consent screen.
app.get("/api/auth/:provider/start", (req, res) => {
  try {
    res.redirect(startOAuth(req.params.provider));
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

app.get("/api/publish", (req, res) => {
  const projectId = isValidProjectId(req.query.projectId) ? req.query.projectId : undefined;
  res.json(publisher.list({ projectId }));
});

// Body: { projectId, clipId, targets: [{ accountId, title?, description?, hashtags?, privacy?, scheduleAt?, tiktokMode? }], allowDuplicate? }
app.post("/api/publish", wrap(async (req, res) => {
  const key = IdempotencyStore.readKey(req);
  const { projectId, clipId, targets, allowDuplicate } = req.body || {};
  const fp = IdempotencyStore.fingerprint("publish", req.body);
  const replay = idem.lookup("publish", key, fp);
  if (replay) {
    res.set("Idempotent-Replayed", "true");
    return res.status(200).json(replay);
  }
  const p = await findProject(projectId);
  const clip = (p.clips || []).find((c) => c.id === clipId);
  if (!clip) throw new HttpError(404, "Clip not found.");
  if (!Array.isArray(targets) || !targets.length || targets.length > 10) throw new HttpError(400, "Pick 1-10 accounts.");
  const created = publisher.create({ projectId, clip, targets, allowDuplicate: !!allowDuplicate });
  idem.remember("publish", key, fp, created);
  res.status(201).json(created);
}));

app.get("/api/publish/preview", wrap(async (req, res) => {
  const p = await findProject(req.query.projectId);
  const clip = (p.clips || []).find((c) => c.id === req.query.clipId);
  if (!clip) throw new HttpError(404, "Clip not found.");
  const platforms = ["youtube", "tiktok", "instagram", "facebook"];
  res.json(Object.fromEntries(platforms.map((pl) => [pl, composeText(pl, clip, clip)])));
}));

app.post("/api/publish/:jobId/cancel", wrap(async (req, res) => {
  const j = publisher.cancel(req.params.jobId);
  if (!j) throw new HttpError(404, "Not found");
  res.json(publisher.view(j));
}));

app.post("/api/publish/:jobId/retry", wrap(async (req, res) => {
  const j = publisher.retry(req.params.jobId);
  if (!j) throw new HttpError(404, "Not found");
  res.json(publisher.view(j));
}));

// Global live feed: project summaries + publish jobs (dashboard / queue views).
app.get("/api/events", (req, res) => {
  const stream = openStream(req, res);
  const pushProject = throttle((p) => stream.send("project", summaryView(p)), 500);
  const onProject = (p) => pushProject(p);
  const onRemoved = (p) => stream.send("removed", { id: p.id });
  const onPublish = (j) => stream.send("publish", j);
  store.on("change", onProject);
  store.on("removed", onRemoved);
  publisher.on("change", onPublish);
  stream.onClose(() => {
    store.off("change", onProject);
    store.off("removed", onRemoved);
    publisher.off("change", onPublish);
  });
});

// ---------------------------------------------------------------- static web (production)
if (fs.existsSync(path.join(WEB_DIST, "index.html"))) {
  app.use(express.static(WEB_DIST, { index: false, maxAge: "1h" }));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(WEB_DIST, "index.html")));
}

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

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
  else if (err instanceof PublishError) status = err.status && err.status < 500 ? 400 : 502;
  if (req.file?.path && status >= 400) fs.rmSync(req.file.path, { force: true });
  if (status >= 500) console.error(`[api] ${req.method} ${req.path}:`, err);
  res.status(status).json({ error: status >= 500 && !config.debugErrors && !(err instanceof PublishError) ? "Internal server error." : message });
});

// ---------------------------------------------------------------- boot
const restored = store.loadFromDisk();
await initDb();
publisher.start();

const server = app.listen(config.port, config.host, () => {
  console.log(`ReelForge API ${VERSION} on http://${config.host}:${config.port}  (python: ${PYTHON_BIN})`);
  console.log(`  restored ${restored} project(s) · ${config.maxConcurrentJobs} worker(s) · LLM ${llmConfigured() ? "on" : "off"}`);
  const configured = providersView().filter((p) => p.configured).map((p) => p.label);
  console.log(`  publishing: ${configured.length ? configured.join(", ") : "no platforms configured (see README → Publishing)"}`);
  if (!isLocalHost(config.host) && !config.apiToken) {
    console.warn("  WARNING: listening on a non-local interface without API_TOKEN, so anyone on the network can use this server.");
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
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
