import { Router } from "express";
import { nanoid } from "nanoid";
import { authRequired } from "./auth.js";
import { getPublisher } from "./publishers/index.js";
import {
  createPublishingJob, listPublishingJobs, getPublishingJobRaw,
  getSocialAccountWithTokens, loadProject,
} from "./db.js";
import { getProject } from "./store.js";
import { clipFile } from "./engine.js";
import { processJob } from "./publishRunner.js";

const router = Router();

// Publish (or schedule) a clip to a connected platform.
router.post("/projects/:id/clips/:clipId/publish", authRequired, async (req, res) => {
  const { platform, title, description, privacy, scheduleAt } = req.body || {};
  const publisher = getPublisher(platform);
  if (!publisher) return res.status(400).json({ error: "Unknown platform." });

  const project = getProject(req.params.id) || (await loadProject(req.params.id));
  if (!project) return res.status(404).json({ error: "Project not found." });
  if (project.userId && project.userId !== req.user.id) {
    return res.status(403).json({ error: "You don't own this project." });
  }
  if (!clipFile(req.params.id, req.params.clipId, ".mp4")) {
    return res.status(404).json({ error: "Clip not found." });
  }
  const account = await getSocialAccountWithTokens(req.user.id, platform);
  if (!account) return res.status(400).json({ error: `Connect your ${publisher.label} account first.` });

  const when = scheduleAt ? Number(scheduleAt) : null;
  const status = when && when > Date.now() ? "scheduled" : "queued";
  const job = await createPublishingJob({
    id: nanoid(16), userId: req.user.id, projectId: req.params.id, clipKey: req.params.clipId,
    platform, status, title, description, privacy, scheduledAt: when,
  });
  if (!job) return res.status(503).json({ error: "Publishing needs the database configured." });

  // Run immediate jobs now rather than waiting for the next scheduler tick.
  if (status === "queued") {
    const raw = await getPublishingJobRaw(job.id);
    if (raw) processJob(raw);
  }
  res.status(201).json(job);
});

router.get("/publishing", authRequired, async (req, res) => {
  res.json(await listPublishingJobs(req.user.id));
});

export default router;
