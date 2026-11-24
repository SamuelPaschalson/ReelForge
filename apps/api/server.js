import express from "express";
import cors from "cors";
import multer from "multer";
import { nanoid } from "nanoid";
import fs from "node:fs";
import path from "node:path";

import { config, ASPECTS, CAPTION_STYLES, MODELS, REFRAME_MODES, MEDIA_EXTS } from "./src/config.js";
import { DATA_DIR, PROJECTS_DIR, PYTHON_BIN, UPLOADS_DIR, WEB_DIST } from "./src/paths.js";
import { store, STAGES } from "./src/store.js";
import { jobs, QueueFull } from "./src/jobs.js";
import { initDb, q, qOne, persistProject, loadProject, deleteProjectRow } from "./src/db.js";
import { securityHeaders, validatePublicUrl, UrlRejected, isValidProjectId, CLIP_ID_RE } from "./src/security.js";
import {
  AuthError, PLANS, ROLES, clampModel, csrfGuard, endAllSessions, loadUser, mountAuthRoutes,
  purgeExpiredSessions, requireRole, requireUser, userView,
} from "./src/auth.js";
import { getSetting, loadSettings, settingsView, updateSettings } from "./src/settings.js";
import { IdempotencyStore, IdempotencyConflict } from "./src/idempotency.js";
import { openStream, throttle } from "./src/sse.js";
import { accounts } from "./src/publish/accounts.js";
import { publisher, providersView, startOAuth, finishOAuth, providerFor, composeText, redirectUri } from "./src/publish/service.js";
import { PublishError } from "./src/publish/http.js";

const VERSION = "0.3.0";
const MAX_ACTIVE_PER_USER = Math.max(1, parseInt(process.env.MAX_ACTIVE_JOBS_PER_USER, 10) || 2);
const app = express();
const idem = new IdempotencyStore(DATA_DIR);

app.disable("x-powered-by");
app.set("trust proxy", "loopback");
app.use(securityHeaders);
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
  credentials: true,
  exposedHeaders: ["Idempotent-Replayed"],
}));
app.use(express.json({ limit: "200kb" }));
app.use("/api", csrfGuard, loadUser);

// ---------------------------------------------------------------- helpers
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isStaff = (u) => u && (u.role === "superadmin" || u.role === "staff");
const llmConfigured = () => !!getSetting("ANTHROPIC_API_KEY");

function parseOptions(body, plan) {
  const b = body || {};
  const boolOf = (v, d) => (v === undefined || v === "" ? d : v === true || v === "true" || v === "1" || v === 1);
  const model = MODELS.has(b.model) ? b.model : "base";
  return {
    aspect: ASPECTS.has(b.aspect) ? b.aspect : "9:16",
    captionStyle: CAPTION_STYLES.has(b.captionStyle) ? b.captionStyle : "bold_center",
    model: plan ? clampModel(model, plan) : model,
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

// Ownership is enforced here: someone else's project is indistinguishable
// from a missing one (404, never 403, so ids can't be probed).
async function findProject(req, id) {
  if (!isValidProjectId(id)) throw new HttpError(404, "Not found");
  const p = store.get(id) || (await loadProject(id));
  if (!p || p.ownerId !== req.user.id) throw new HttpError(404, "Not found");
  return p;
}

function deleteProjectFiles(p) {
  store.remove(p.id);
  deleteProjectRow(p.id);
  setTimeout(() => {
    fs.rmSync(path.join(PROJECTS_DIR, p.id), { recursive: true, force: true });
    if (p.source?.kind === "upload" && p.source.input?.startsWith(UPLOADS_DIR)) fs.rmSync(p.source.input, { force: true });
  }, 1500); // let a just-killed process release its file handles (Windows)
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

// ---------------------------------------------------------------- public
app.get("/api/health", (_req, res) => res.json({ ok: true, version: VERSION }));

// ---------------------------------------------------------------- auth
mountAuthRoutes(app, {
  wrap,
  onUserCreated: async (user) => {
    if (user.role === "superadmin") claimLegacyProjects(user.id);
  },
  onUserDeleted: async (user) => {
    for (const p of store.list().filter((x) => x.ownerId === user.id)) {
      jobs.cancel(p.id);
      deleteProjectFiles(p);
    }
    accounts.forgetOwner(user.id);
    publisher.forgetOwner(user.id);
  },
});

// Everything below needs a signed-in user.
app.use("/api", (req, res, next) => {
  if (/^\/auth\/[a-z]+\/callback$/.test(req.path)) return next(); // platform OAuth returns (state carries the user)
  return requireUser(req, res, next);
});

// What this user can do (drives the UI).
app.get("/api/workspace", (req, res) => {
  const staff = isStaff(req.user);
  res.json({
    user: userView(req.user),
    llm: llmConfigured(),
    limits: { maxUploadMb: config.maxUploadMb, maxActiveJobs: MAX_ACTIVE_PER_USER },
    queue: jobs.stats,
    publishing: providersView().map((p) => (staff ? p : { ...p, setupHint: p.configured ? null : "Not enabled yet. Ask your admin." })),
  });
});

// ---------------------------------------------------------------- projects
// Create: multipart file upload OR { url } JSON. Honors Idempotency-Key (per
// user), so a retried / double-submitted request returns the original project.
app.post("/api/projects", assignId, upload.single("file"), wrap(async (req, res) => {
  const scope = `create:${req.user.id}`;
  const key = IdempotencyStore.readKey(req);
  const body = req.body || {};
  const options = parseOptions(body, req.user.plan);
  const fp = IdempotencyStore.fingerprint(scope, {
    options, url: body.url || null, file: req.file ? [req.file.originalname, req.file.size] : null,
  });
  const replay = idem.lookup(scope, key, fp);
  if (replay && store.get(replay.id)) {
    if (req.file) fs.rmSync(req.file.path, { force: true }); // duplicate upload: discard
    res.set("Idempotent-Replayed", "true");
    return res.status(200).json(replay);
  }

  const active = store.list().filter((p) => p.ownerId === req.user.id && ["queued", "running"].includes(p.status)).length;
  if (active >= MAX_ACTIVE_PER_USER) {
    throw new HttpError(429, `You already have ${active} video${active === 1 ? "" : "s"} processing. Wait for one to finish.`);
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
  const project = store.create({ id, ownerId: req.user.id, source, options, idempotencyKey: key });
  try {
    jobs.enqueue(id);
  } catch (e) {
    store.update(id, { status: "error", error: e.message }, { immediate: true });
    throw new HttpError(429, e.message);
  }
  persistProject(project);
  const result = { id, status: project.status };
  idem.remember(scope, key, fp, result);
  res.status(201).json(result);
}));

app.get("/api/projects", (req, res) => {
  res.json(store.list().filter((p) => p.ownerId === req.user.id).map(summaryView).slice(0, 200));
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
  if (p.source.kind === "upload" && !fs.existsSync(p.source.input)) throw new HttpError(410, "The uploaded file is gone. Start a new project.");
  store.resetForRun(p.id, p.job === "rerender" ? "rerender" : "run");
  jobs.enqueue(p.id);
  res.json(projectView(store.get(p.id)));
}));

// Re-render with a new look (aspect / captions / effects), no re-transcription.
app.post("/api/projects/:id/rerender", wrap(async (req, res) => {
  const p = await findProject(req, req.params.id);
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
  const p = await findProject(req, req.params.id);
  jobs.cancel(p.id);
  deleteProjectFiles(p);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- clip files
function sendClip(ext, { download = false, type } = {}) {
  return wrap(async (req, res) => {
    const p = await findProject(req, req.params.id);
    if (!CLIP_ID_RE.test(req.params.clipId)) throw new HttpError(404, "Not found");
    const file = path.join(PROJECTS_DIR, p.id, "clips", `${req.params.clipId}${ext}`);
    if (!fs.existsSync(file)) throw new HttpError(404, "Not found");
    res.set("Cache-Control", "private, max-age=604800");
    if (type) res.type(type);
    if (download) return res.download(file, `reelforge-${p.id}-${req.params.clipId}${ext}`);
    res.sendFile(file); // Range requests for seeking
  });
}

app.get("/api/projects/:id/clips/:clipId/video", sendClip(".mp4"));
app.get("/api/projects/:id/clips/:clipId/thumb", sendClip(".jpg"));
app.get("/api/projects/:id/clips/:clipId/download", sendClip(".mp4", { download: true }));
app.get("/api/projects/:id/clips/:clipId/srt", sendClip(".srt", { download: true, type: "application/x-subrip" }));

// ---------------------------------------------------------------- connected accounts
app.get("/api/accounts", (req, res) => {
  const staff = isStaff(req.user);
  res.json({
    providers: providersView().map((p) => (staff ? p : { ...p, setupHint: p.configured ? null : "Not enabled yet. Ask your admin." })),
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
  const { projectId, clipId, targets, allowDuplicate } = req.body || {};
  const fp = IdempotencyStore.fingerprint(scope, req.body);
  const replay = idem.lookup(scope, key, fp);
  if (replay) {
    res.set("Idempotent-Replayed", "true");
    return res.status(200).json(replay);
  }
  const p = await findProject(req, projectId);
  const clip = (p.clips || []).find((c) => c.id === clipId);
  if (!clip) throw new HttpError(404, "Clip not found.");
  if (!Array.isArray(targets) || !targets.length || targets.length > 10) throw new HttpError(400, "Pick 1-10 accounts.");
  const created = publisher.create({ ownerId: req.user.id, projectId, clip, targets, allowDuplicate: !!allowDuplicate });
  idem.remember(scope, key, fp, created);
  res.status(201).json(created);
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

app.post("/api/publish/:jobId/retry", wrap(async (req, res) => {
  const j = publisher.retry(req.params.jobId, req.user.id);
  if (!j) throw new HttpError(404, "Not found");
  res.json(publisher.view(j));
}));

// ---------------------------------------------------------------- live updates
// One stream per browser tab, scoped to the signed-in user. Carries project
// summaries + publish jobs; with ?project=<id> also that project's full view.
app.get("/api/events", wrap(async (req, res) => {
  const me = req.user.id;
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

app.get("/api/admin/stats", adminOnly, wrap(async (_req, res) => {
  const users = await qOne(`SELECT COUNT(*) total, SUM(status = 'suspended') suspended,
      SUM(created_at > ?) last7 FROM users`, [Date.now() - 7 * 864e5]);
  const plans = await q(`SELECT plan, COUNT(*) n FROM users GROUP BY plan`);
  const all = store.list();
  res.json({
    users: { total: Number(users.total), suspended: Number(users.suspended || 0), newLast7Days: Number(users.last7 || 0) },
    plans: Object.fromEntries(plans.map((r) => [r.plan, Number(r.n)])),
    projects: { total: all.length, active: all.filter((p) => ["queued", "running"].includes(p.status)).length },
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
  const { plan, status, role, credits } = req.body || {};
  const sets = [];
  const args = [];
  if (plan !== undefined) {
    if (!PLANS[plan]) throw new HttpError(400, "Unknown plan.");
    sets.push("plan = ?"); args.push(plan);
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
  else if (err instanceof AuthError) status = err.status;
  else if (err instanceof PublishError) status = err.status && err.status < 500 ? 400 : 502;
  if (req.file?.path && status >= 400) fs.rmSync(req.file.path, { force: true });
  if (status >= 500) console.error(`[api] ${req.method} ${req.path}:`, err);
  res.status(status).json({ error: status >= 500 && !config.debugErrors && !(err instanceof PublishError) ? "Internal server error." : message });
});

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
} catch (e) {
  console.error(`\n[db] Can't connect to MySQL: ${e.message}`);
  console.error("     ReelForge needs MySQL for accounts. Check MYSQL_* in apps/api/.env and that MySQL is running.\n");
  process.exit(1);
}
await loadSettings();
const restored = store.loadFromDisk();
const nAccounts = await accounts.load();
const nJobs = await publisher.load();
const firstAdmin = await qOne(`SELECT id FROM users WHERE role = 'superadmin' ORDER BY created_at LIMIT 1`);
if (firstAdmin) claimLegacyProjects(firstAdmin.id);
publisher.start();
purgeExpiredSessions();
setInterval(purgeExpiredSessions, 6 * 60 * 60 * 1000).unref();

const server = app.listen(config.port, config.host, () => {
  const users = "accounts enabled";
  console.log(`ReelForge API ${VERSION} on http://${config.host}:${config.port}  (python: ${PYTHON_BIN})`);
  console.log(`  ${users} · restored ${restored} project(s), ${nAccounts} connected account(s), ${nJobs} publish job(s)`);
  console.log(`  ${config.maxConcurrentJobs} worker(s) · LLM ${llmConfigured() ? "on" : "off"} · max ${MAX_ACTIVE_PER_USER} active job(s) per user`);
  if (!firstAdmin) console.log("  No users yet: the first person to sign up becomes the super admin.");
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
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
