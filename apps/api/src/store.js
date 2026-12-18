// Project store: in-memory for speed, persisted to <project>/job.json so history
// survives restarts with zero setup (MySQL in db.js is an optional mirror).
// Emits "change" (project) events that drive the live SSE views.
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";

import { PROJECTS_DIR } from "./paths.js";
import { STAGES } from "./progress.js";
import { readJson, writeJsonAtomic } from "./fsutil.js";

export { STAGES };
const LOG_MAX = 120;
const ACTIVE = new Set(["queued", "running"]);

class ProjectStore extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(500); // one listener per open SSE stream
    this.projects = new Map();
    this.timers = new Map();
  }

  jobFile(id) {
    return path.join(PROJECTS_DIR, id, "job.json");
  }

  // Rebuild state from disk. Jobs that were queued/running when the server died
  // are marked "interrupted" (retryable, the engine resumes from its cache).
  loadFromDisk() {
    this.interruptedNow = [];
    if (!fs.existsSync(PROJECTS_DIR)) return 0;
    let n = 0;
    for (const id of fs.readdirSync(PROJECTS_DIR)) {
      const p = readJson(this.jobFile(id));
      if (!p || p.id !== id) continue;
      if (ACTIVE.has(p.status)) {
        p.status = "error";
        p.interrupted = true;
        p.error = "Interrupted by a server restart. Press Retry to resume.";
        p.message = "";
        this.interruptedNow.push(id);
      }
      this.projects.set(id, p);
      n += 1;
    }
    return n;
  }

  create({ id, ownerId = null, source, options, idempotencyKey = null }) {
    const now = Date.now();
    const project = {
      id,
      ownerId,
      source, // { kind: 'upload'|'url', name, input }
      options,
      status: "queued", // queued | running | done | error | canceled
      job: "run",       // run | rerender
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      finishedAt: null,
      stages: Object.fromEntries(STAGES.map((s) => [s, "pending"])),
      progress: 0,
      message: "Waiting for a free worker…",
      totalClips: null,
      clips: [],
      nFailed: 0,
      llmUsed: false,
      error: null,
      errorDetail: null,
      log: [],
      idempotencyKey,
    };
    this.projects.set(id, project);
    this.persist(project, true);
    this.emit("change", project);
    return project;
  }

  get(id) {
    return this.projects.get(id);
  }

  list() {
    return [...this.projects.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  update(id, patch, { immediate = false } = {}) {
    const p = this.projects.get(id);
    if (!p) return null;
    Object.assign(p, patch, { updatedAt: Date.now() });
    this.persist(p, immediate || "status" in patch);
    this.emit("change", p);
    return p;
  }

  addLog(id, msg) {
    const p = this.projects.get(id);
    if (!p || !msg) return;
    const last = p.log[p.log.length - 1];
    if (last && last.msg === msg) return;
    p.log.push({ t: Date.now(), msg });
    if (p.log.length > LOG_MAX) p.log.splice(0, p.log.length - LOG_MAX);
  }

  markStage(id, stage, state) {
    const p = this.projects.get(id);
    if (!p || !(stage in p.stages)) return;
    if (state === "running") {
      const idx = STAGES.indexOf(stage);
      for (let i = 0; i < idx; i++) p.stages[STAGES[i]] = "done";
    }
    p.stages[stage] = state;
  }

  resetForRun(id, job = "run", { auto = false } = {}) {
    const p = this.projects.get(id);
    if (!p) return null;
    const stages = Object.fromEntries(
      STAGES.map((s) => [s, job === "rerender" && s !== "render" ? "done" : "pending"]),
    );
    return this.update(id, {
      status: "queued", job, stages, progress: job === "rerender" ? 72 : 0,
      message: "Waiting for a free worker…", error: null, errorDetail: null,
      interrupted: false, finishedAt: null, totalClips: null,
      retryAt: null,
      ...(auto ? {} : { autoResumes: 0, autoRetries: 0 }),
    }, { immediate: true });
  }

  remove(id) {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const p = this.projects.get(id);
    this.projects.delete(id);
    if (p) this.emit("removed", p);
  }

  // Debounced persistence: progress lines arrive many times a second.
  persist(p, immediate = false) {
    const write = () => {
      this.timers.delete(p.id);
      if (!this.projects.has(p.id)) return;
      try {
        writeJsonAtomic(this.jobFile(p.id), p);
      } catch (e) {
        console.warn(`[store] persist ${p.id} failed: ${e.message}`);
      }
    };
    clearTimeout(this.timers.get(p.id));
    if (immediate) write();
    else this.timers.set(p.id, setTimeout(write, 500));
  }

  flushAll() {
    for (const p of this.projects.values()) this.persist(p, true);
  }
}

export const store = new ProjectStore();
