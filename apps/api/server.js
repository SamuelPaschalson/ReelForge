import express from "express";
import cors from "cors";
import multer from "multer";
import { nanoid } from "nanoid";
import path from "node:path";

import { UPLOADS_DIR } from "./src/paths.js";
import { createProject, getProject, listProjects, STAGES } from "./src/store.js";
import { runEngine, clipFile } from "./src/engine.js";
import { initDb, persistProject, loadProject, loadRecent } from "./src/db.js";

const PORT = process.env.PORT || 3001;
const app = express();
app.use(cors());
app.use(express.json());

const ASPECTS = new Set(["9:16", "4:5", "1:1", "16:9"]);
const STYLES = new Set(["bold_center", "clean_lower"]);
const MODELS = new Set(["tiny.en", "tiny", "base", "small", "medium"]);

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
    clips: p.clips.map((c) => clipView(p.id, c)),
  };
}

app.get("/api/health", (_req, res) => res.json({ ok: true }));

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

  const options = {
    aspect: ASPECTS.has(body.aspect) ? body.aspect : "9:16",
    captionStyle: STYLES.has(body.captionStyle) ? body.captionStyle : "bold_center",
    model: MODELS.has(body.model) ? body.model : "base",
    n: Math.min(20, Math.max(1, parseInt(body.n, 10) || 8)),
  };

  const id = nanoid(12);
  const project = createProject({ id, source, options });
  persistProject(project); // record it immediately (durable layer, if enabled)
  runEngine(project);
  res.status(201).json({ id, status: project.status });
});

app.get("/api/projects", async (_req, res) => {
  const live = listProjects();
  const byId = new Map();
  for (const r of await loadRecent(50)) byId.set(r.id, r);
  for (const p of live) {
    byId.set(p.id, { id: p.id, status: p.status, name: p.source.name, createdAt: p.createdAt, nClips: p.clips.length });
  }
  res.json([...byId.values()].sort((a, b) => b.createdAt - a.createdAt));
});

app.get("/api/projects/:id", async (req, res) => {
  const p = getProject(req.params.id) || (await loadProject(req.params.id));
  if (!p) return res.status(404).json({ error: "Not found" });
  res.json(projectView(p));
});

function sendClip(req, res, ext, { download = false } = {}) {
  const file = clipFile(req.params.id, req.params.clipId, ext);
  if (!file) return res.status(404).json({ error: "Not found" });
  if (download) return res.download(file, `${req.params.id}-${req.params.clipId}.mp4`);
  res.sendFile(file); // express handles Range requests for video seeking
}

app.get("/api/projects/:id/clips/:clipId/video", (req, res) => sendClip(req, res, ".mp4"));
app.get("/api/projects/:id/clips/:clipId/thumb", (req, res) => sendClip(req, res, ".jpg"));
app.get("/api/projects/:id/clips/:clipId/download", (req, res) => sendClip(req, res, ".mp4", { download: true }));

await initDb();
app.listen(PORT, () => {
  console.log(`ReelForge API listening on http://localhost:${PORT}`);
});
