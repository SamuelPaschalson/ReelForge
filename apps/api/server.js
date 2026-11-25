import "./src/env.js"; // must be first — loads .env before anything reads process.env
import express from "express";
import cors from "cors";
import multer from "multer";
import cookieParser from "cookie-parser";
import { nanoid } from "nanoid";
import path from "node:path";

import fs from "node:fs";
import { UPLOADS_DIR, PROJECTS_DIR } from "./src/paths.js";
import { createProject, getProject, listProjects, removeProject, STAGES } from "./src/store.js";
import { runEngine, clipFile } from "./src/engine.js";
import { initDb, persistProject, loadProject, loadRecent, updateUserFields, listUserClips, deleteProjectDb } from "./src/db.js";
import { optionalAuth, authRequired, clampModel, publicUser } from "./src/auth.js";
import authRouter from "./src/authRoutes.js";
import adminRouter from "./src/adminRoutes.js";
import brandRouter from "./src/brandRoutes.js";
import connectRouter from "./src/connectRoutes.js";
import publishRouter from "./src/publishRoutes.js";
import { startScheduler } from "./src/publishRunner.js";

const PORT = process.env.PORT || 3001;
const app = express();
app.use(cors());
app.use(express.json());
app.use(cookieParser());
app.use(optionalAuth); // attaches req.user (or null) to every request

const isStaff = (u) => u && (u.role === "staff" || u.role === "superadmin");

const ASPECTS = new Set(["9:16", "4:5", "1:1", "16:9"]);
const STYLES = new Set(["bold_center", "clean_lower"]);
const MODELS = new Set(["tiny.en", "tiny", "base", "small", "medium"]);
const LANGS = new Set(["", "en", "es", "fr", "de", "pt", "it", "nl", "hi", "ja", "ko", "zh", "ru", "ar", "tr", "pl", "id", "uk", "vi", "sv"]);
const truthy = (v) => v === true || v === "true";

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
    cb(null, `${Date.now()}-${safe}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 2 * 1024 * 1024 * 1024 } });

function clipView(projectId, c) {
  const base = `/api/projects/${projectId}/clips/${c.id}`;
  return {
    ...c,
    videoUrl: `${base}/video`,
    thumbUrl: c.hasThumb ? `${base}/thumb` : null,
    downloadUrl: `${base}/download`,
    captionsUrl: `${base}/captions`,
  };
}

function projectView(p) {
  return {
    id: p.id,
    status: p.status,
    source: { kind: p.source.kind, name: p.source.name },
    options: p.options,
    stages: STAGES.map((s) => ({ key: s, state: p.stages[s] })),
    message: p.message,
    error: p.error,
    createdAt: p.createdAt,
    transcriptUrl: fs.existsSync(path.join(PROJECTS_DIR, p.id, "transcript.srt")) ? `/api/projects/${p.id}/transcript` : null,
    clips: p.clips.map((c) => clipView(p.id, c)),
  };
}

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/brand-kits", brandRouter);
app.use("/api/connect", connectRouter);
app.use("/api/social", connectRouter);  // /api/social/accounts, /api/social/platforms
app.use("/api", publishRouter);         // /api/projects/:id/clips/:clipId/publish, /api/publishing

// Self-serve mock billing: set your own plan (no real payment).
app.post("/api/billing/plan", authRequired, async (req, res) => {
  const { plan } = req.body || {};
  if (!["free", "creator", "pro"].includes(plan)) return res.status(400).json({ error: "Invalid plan." });
  const u = await updateUserFields(req.user.id, { plan });
  res.json({ user: publicUser(u) });
});

// Create a project: multipart file upload OR { url } in JSON.
app.post("/api/projects", upload.single("file"), (req, res) => {
  const body = req.body || {};
  let source;
  if (req.file) {
    source = { kind: "upload", name: req.file.originalname, input: req.file.path };
  } else if (body.url && /^https?:\/\//i.test(body.url)) {
    source = { kind: "url", name: body.url, input: body.url };
  } else {
    return res.status(400).json({ error: "Provide a video file or a valid http(s) URL." });
  }

  // Optional brand-kit caption overrides (JSON string from multipart, or object).
  let caption = null;
  if (body.caption) {
    try {
      const parsed = typeof body.caption === "string" ? JSON.parse(body.caption) : body.caption;
      if (parsed && typeof parsed === "object") caption = parsed;
    } catch { /* ignore malformed */ }
  }

  const options = {
    aspect: ASPECTS.has(body.aspect) ? body.aspect : "9:16",
    captionStyle: STYLES.has(body.captionStyle) ? body.captionStyle : "bold_center",
    caption, // brand-kit overrides; engine validates/falls back per-field
    model: MODELS.has(body.model) ? body.model : "base",
    language: LANGS.has(body.language) ? (body.language || null) : null,
    denoise: truthy(body.denoise),
    trimSilence: truthy(body.trimSilence),
    n: Math.min(20, Math.max(1, parseInt(body.n, 10) || 8)),
  };
  // Signed-in users are gated to their plan's model tier (Flash < Pro < Max).
  // Anonymous local use is unrestricted.
  if (req.user) options.model = clampModel(options.model, req.user.plan);

  const id = nanoid(12);
  const project = createProject({ id, source, options, userId: req.user?.id || null });
  persistProject(project); // record it immediately (durable layer, if enabled)
  runEngine(project);
  res.status(201).json({ id, status: project.status });
});

app.get("/api/projects", async (req, res) => {
  const uid = req.user?.id || null;
  // Signed-in: your projects. Anonymous: only unowned (local) ones.
  const live = listProjects().filter((p) => (uid ? p.userId === uid : !p.userId));
  const byId = new Map();
  for (const r of await loadRecent(50, uid)) byId.set(r.id, { ...r, cover: null });
  for (const p of live) {
    const withThumb = p.clips.find((c) => c.hasThumb);
    byId.set(p.id, {
      id: p.id,
      status: p.status,
      name: p.source.name,
      createdAt: p.createdAt,
      nClips: p.clips.length,
      cover: withThumb ? `/api/projects/${p.id}/clips/${withThumb.id}/thumb` : null,
    });
  }
  res.json([...byId.values()].sort((a, b) => b.createdAt - a.createdAt));
});

// Assets library — every clip the user has generated, across projects.
app.get("/api/assets", authRequired, async (req, res) => {
  const clips = await listUserClips(req.user.id);
  res.json(clips.map((c) => {
    const base = `/api/projects/${c.projectId}/clips/${c.clipKey}`;
    return {
      ...c,
      id: c.clipKey,
      videoUrl: `${base}/video`,
      thumbUrl: c.hasThumb ? `${base}/thumb` : null,
      downloadUrl: `${base}/download`,
    };
  }));
});

app.get("/api/projects/:id", async (req, res) => {
  const p = getProject(req.params.id) || (await loadProject(req.params.id));
  if (!p) return res.status(404).json({ error: "Not found" });
  // An owned project is visible to its owner and to staff/super admins.
  if (p.userId && req.user?.id !== p.userId && !isStaff(req.user)) {
    return res.status(403).json({ error: "You don't have access to this project." });
  }
  res.json(projectView(p));
});

// Delete a project (DB rows + files on disk).
app.delete("/api/projects/:id", authRequired, async (req, res) => {
  const p = getProject(req.params.id) || (await loadProject(req.params.id));
  if (!p) return res.status(404).json({ error: "Not found" });
  if (p.userId && p.userId !== req.user.id && !isStaff(req.user)) {
    return res.status(403).json({ error: "You can't delete this project." });
  }
  await deleteProjectDb(req.params.id);
  removeProject(req.params.id);
  if (/^[A-Za-z0-9_-]+$/.test(req.params.id)) {
    try { fs.rmSync(path.join(PROJECTS_DIR, req.params.id), { recursive: true, force: true }); } catch { /* ignore */ }
  }
  res.json({ ok: true });
});

function sendClip(req, res, ext, { download = false } = {}) {
  const file = clipFile(req.params.id, req.params.clipId, ext);
  if (!file) return res.status(404).json({ error: "Not found" });
  if (download) return res.download(file, `${req.params.id}-${req.params.clipId}${ext}`);
  res.sendFile(file); // express handles Range requests for video seeking
}

app.get("/api/projects/:id/clips/:clipId/video", (req, res) => sendClip(req, res, ".mp4"));
app.get("/api/projects/:id/clips/:clipId/thumb", (req, res) => sendClip(req, res, ".jpg"));
app.get("/api/projects/:id/clips/:clipId/download", (req, res) => sendClip(req, res, ".mp4", { download: true }));
app.get("/api/projects/:id/clips/:clipId/captions", (req, res) => sendClip(req, res, ".srt", { download: true }));

// Full project transcript (SRT).
app.get("/api/projects/:id/transcript", (req, res) => {
  if (!/^[A-Za-z0-9_-]+$/.test(req.params.id)) return res.status(400).json({ error: "Bad id" });
  const file = path.join(PROJECTS_DIR, req.params.id, "transcript.srt");
  if (!fs.existsSync(file)) return res.status(404).json({ error: "Not found" });
  res.download(file, `${req.params.id}-transcript.srt`);
});

await initDb();
startScheduler(); // picks up scheduled publishing jobs (no-op without a DB)
app.listen(PORT, () => {
  console.log(`ReelForge API listening on http://localhost:${PORT}`);
});
