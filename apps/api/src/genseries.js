// Generation series (GENERATION.md §6): a topic list on a schedule. At each slot
// the next topic becomes one generated Story video; when it is ready it is posted
// to the chosen channels, or held for review first. Time-driven (no external feed),
// so it is a sibling of the channel-watching autopilot in autopilot.js and shares
// its shape: a JSON store and a periodic tick with injected deps (so the heavy
// lifting — making a project, posting — stays in server.js and stays testable).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import { DATA_DIR } from "./paths.js";
import { CADENCES } from "./publish/series.js";
import { nextSlots } from "./autopilot.js";

const FILE = path.join(DATA_DIR, "gen-series.json");
export const MAX_PER_USER = 3;      // active or paused series one account may keep
export const MAX_TOPICS = 60;       // topics queued in one series
const RUNS_KEPT = 60;
const HOUR = 3600_000;
const STYLES = ["explainer", "story", "facts", "motivation"];

export class GenSeriesError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

// ---------------------------------------------------------------- pure helpers

/** Topics pasted as lines or an array -> a clean, de-duped, capped list. */
export function parseTopics(raw) {
  const arr = Array.isArray(raw) ? raw : String(raw || "").split(/\r?\n/);
  const out = [];
  const seen = new Set();
  for (const t of arr) {
    const c = clean(t, 500);
    const key = c.toLowerCase();
    if (c.length >= 3 && !seen.has(key)) { seen.add(key); out.push(c); }
    if (out.length >= MAX_TOPICS) break;
  }
  return out;
}

/** Index of the next topic to start, or -1 when the list is used up. */
export const nextTopicIndex = (s) => (s.cursor < s.topics.length ? s.cursor : -1);

/** Have we already started the day's allowance of generations? */
export function overDailyCap(s, now = Date.now()) {
  const startedToday = (s.runs || []).filter((r) => r.startedAt && now - r.startedAt < 24 * HOUR).length;
  return startedToday >= s.maxPerDay;
}

/** The next slot at or after `after`, on the series' anchor + cadence grid. */
export const slotAfter = (s, after) =>
  nextSlots({ anchor: s.schedule.anchor, everyHours: s.schedule.everyHours, after, count: 1 })[0];

// ---------------------------------------------------------------- store

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return []; }
}
function save(list) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list));
  fs.renameSync(tmp, FILE);
}

export const view = (s) => s && ({
  id: s.id, name: s.name, status: s.status, format: s.format, approval: s.approval,
  settings: s.settings, schedule: s.schedule, post: s.post, maxPerDay: s.maxPerDay,
  topicsTotal: s.topics.length, topicsLeft: Math.max(0, s.topics.length - s.cursor),
  nextRunAt: s.status === "active" && nextTopicIndex(s) >= 0 ? s.nextRunAt : null,
  lastError: s.lastError || null, runs: (s.runs || []).slice(0, RUNS_KEPT), createdAt: s.createdAt,
});

export class GenSeries {
  constructor() { this.list = load(); this.busy = false; }

  persist() { save(this.list); }
  mine(ownerId) { return this.list.filter((s) => s.ownerId === ownerId).sort((a, b) => b.createdAt - a.createdAt); }
  get(id, ownerId) { return this.list.find((s) => s.id === id && s.ownerId === ownerId) || null; }

  /**
   * body: { name, topics, style, voice, language, minutes, aspect, captionStyle,
   *   music, watermarkMode, watermark, brandKitId, everyHours, anchor, timeZone,
   *   accountIds, privacy, hashtags, approval, maxPerDay }
   */
  create(user, body, { accountOk }) {
    if (this.mine(user.id).length >= MAX_PER_USER) throw new GenSeriesError(429, `You can run up to ${MAX_PER_USER} series.`);
    const topics = parseTopics(body.topics);
    if (!topics.length) throw new GenSeriesError(400, "Add at least one topic, one per line.");
    const ids = Array.isArray(body.accountIds) ? [...new Set(body.accountIds.map(String))].slice(0, 5) : [];
    if (!ids.length) throw new GenSeriesError(400, "Pick at least one channel to post to.");
    for (const id of ids) if (!accountOk(id)) throw new GenSeriesError(400, "One of those channels isn't connected any more.");
    const everyHours = Number(body.everyHours) || 24;
    if (!CADENCES[everyHours]) throw new GenSeriesError(400, "Pick how often to post.");
    const anchor = Number(new Date(body.anchor));
    if (!Number.isFinite(anchor)) throw new GenSeriesError(400, "Pick the time of day for the first video.");
    const now = Date.now();
    const s = {
      id: `gs_${crypto.randomBytes(8).toString("hex")}`,
      ownerId: user.id,
      name: clean(body.name, 60) || topics[0].slice(0, 60),
      status: "active",
      format: "story", // only Story videos for now (recap needs a source film)
      topics,
      cursor: 0,
      settings: {
        style: STYLES.includes(body.style) ? body.style : "explainer",
        voice: clean(body.voice, 40) || undefined,
        language: clean(body.language, 24) || "English",
        minutes: Math.round(Math.min(10, Math.max(0.25, Number(body.minutes) || 1)) * 4) / 4,
        aspect: ["9:16", "1:1", "16:9"].includes(body.aspect) ? body.aspect : "9:16",
        captionStyle: clean(body.captionStyle, 32) || "bold_center",
        music: ["off", "auto"].includes(body.music) ? body.music : "auto",
        watermarkMode: body.watermarkMode, watermark: body.watermark,
        brandKitId: body.brandKitId && body.brandKitId !== "none" ? clean(body.brandKitId, 40) : undefined,
      },
      schedule: { everyHours, anchor, timeZone: clean(body.timeZone, 64) || undefined },
      post: {
        accountIds: ids,
        privacy: ["public", "unlisted", "private"].includes(body.privacy) ? body.privacy : "public",
        hashtags: (Array.isArray(body.hashtags) ? body.hashtags : []).map((h) => clean(h, 40).replace(/^#?/, "#")).filter((h) => h.length > 1).slice(0, 10),
      },
      approval: body.approval === "review" ? "review" : "auto",
      maxPerDay: Math.min(4, Math.max(1, parseInt(body.maxPerDay, 10) || 1)),
      failStreak: 0,
      nextRunAt: slotAfter({ schedule: { everyHours, anchor } }, now - 60_000), // first slot from now
      runs: [],
      lastError: null,
      createdAt: now,
    };
    this.list.push(s);
    this.persist();
    return s;
  }

  update(user, id, patch) {
    const s = this.get(id, user.id);
    if (!s) throw new GenSeriesError(404, "Series not found.");
    if (patch.status === "active" || patch.status === "paused") {
      if (patch.status === "active" && nextTopicIndex(s) < 0 && !s.runs.some((r) => r.status === "making")) {
        throw new GenSeriesError(400, "This series has used up its topics. Add more to run it again.");
      }
      s.status = patch.status;
      if (patch.status === "active") { s.lastError = null; s.failStreak = 0; s.nextRunAt = Math.min(s.nextRunAt, Date.now()); }
    }
    if (patch.name !== undefined) s.name = clean(patch.name, 60) || s.name;
    if (patch.approval === "auto" || patch.approval === "review") s.approval = patch.approval;
    if (patch.maxPerDay !== undefined) s.maxPerDay = Math.min(4, Math.max(1, parseInt(patch.maxPerDay, 10) || s.maxPerDay));
    if (patch.everyHours !== undefined && CADENCES[Number(patch.everyHours)]) s.schedule.everyHours = Number(patch.everyHours);
    if (patch.privacy && ["public", "unlisted", "private"].includes(patch.privacy)) s.post.privacy = patch.privacy;
    if (Array.isArray(patch.addTopics)) { // append more topics; a finished series can run again
      const more = parseTopics([...s.topics, ...patch.addTopics]).slice(s.topics.length);
      if (more.length) { s.topics = s.topics.concat(more).slice(0, MAX_TOPICS * 4); if (s.status === "done") s.status = "paused"; }
    }
    this.persist();
    return s;
  }

  remove(user, id) {
    const before = this.list.length;
    this.list = this.list.filter((s) => !(s.id === id && s.ownerId === user.id));
    if (this.list.length === before) throw new GenSeriesError(404, "Series not found.");
    this.persist();
  }

  newRun(topic) {
    return { topic, status: "waiting", at: Date.now(), startedAt: null, projectId: null, posts: 0, note: null };
  }

  // Approve (or reject) a run that was held for review.
  async approveRun(user, id, runId, deps, approve = true) {
    const s = this.get(id, user.id);
    if (!s) throw new GenSeriesError(404, "Series not found.");
    const run = (s.runs || []).find((r) => r.id === runId);
    if (!run || run.status !== "review") throw new GenSeriesError(404, "That video isn't waiting for review.");
    if (!approve) { run.status = "skipped"; run.note = "You skipped this one."; this.persist(); return view(s); }
    const p = deps.getProject(run.projectId);
    if (!p || p.status !== "done") throw new GenSeriesError(409, "That video isn't ready yet.");
    await this._schedule(s, run, p, deps);
    this.persist();
    return view(s);
  }

  async _schedule(s, run, project, deps) {
    const user = await deps.loadUser(s.ownerId);
    if (!user) { run.status = "failed"; run.note = "Your account wasn't found."; return; }
    run.posts = await deps.schedule(user, s, project, run);
    run.firstPostAt = Date.now();
    run.status = "scheduled";
  }

  /**
   * One pass over every series. deps:
   *   loadUser(id) -> user | null
   *   startProject(user, series, run) -> { id } | { wait: true }  (throws .status/.message)
   *   getProject(id) -> project | null
   *   schedule(user, series, project, run) -> number of posts created
   */
  async tick(deps, now = Date.now()) {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const s of this.list) {
        try { await this.step(s, deps, now); } catch (e) { s.lastError = clean(e.message, 240); }
      }
      this.persist();
    } finally {
      this.busy = false;
    }
  }

  async step(s, deps, now) {
    // 1) Advance videos that are being made.
    for (const run of s.runs.filter((r) => r.status === "making")) {
      const p = deps.getProject(run.projectId);
      if (!p) { Object.assign(run, { status: "failed", note: "The project was deleted." }); s.failStreak += 1; continue; }
      if (p.status === "done") {
        s.failStreak = 0;
        if (s.approval === "review") { run.status = "review"; run.note = "Ready for your review."; }
        else await this._schedule(s, run, p, deps);
      } else if (["error", "canceled"].includes(p.status)) {
        Object.assign(run, { status: "failed", note: clean(p.error || "The video couldn't be made.", 200) });
        s.failStreak += 1;
      }
    }
    // Two failures in a row: stop and tell the user (bad key, out of credits, etc.).
    if (s.failStreak >= 2 && s.status === "active") {
      s.status = "paused";
      s.lastError = "Paused after two videos in a row failed. Fix the problem above, then turn the series back on.";
    }
    if (s.status !== "active") return;

    // Every topic has run and nothing is still being made or waiting on review: done.
    if (nextTopicIndex(s) < 0 && !s.runs.some((r) => r.status === "making" || r.status === "review")) {
      s.status = "done";
      return;
    }

    // 2) Start the next topic when its slot is due, one at a time, within the daily cap.
    if (s.runs.some((r) => r.status === "making")) return;
    if (now < s.nextRunAt || overDailyCap(s, now)) return;
    const idx = nextTopicIndex(s);
    if (idx < 0) return;
    const user = await deps.loadUser(s.ownerId);
    if (!user) return;
    const run = this.newRun(s.topics[idx]);
    run.id = `r_${crypto.randomBytes(6).toString("hex")}`;
    try {
      const r = await deps.startProject(user, s, run);
      if (r?.wait) return; // the user has other videos processing; try next pass
      Object.assign(run, { status: "making", projectId: r.id, startedAt: now });
      s.runs.unshift(run);
      s.runs = s.runs.slice(0, RUNS_KEPT);
      s.cursor += 1;
      s.nextRunAt = slotAfter(s, now); // the next slot after this start
      s.lastError = null;
    } catch (e) {
      if (e.status === 402) { // out of credits: pause until the user tops up
        s.status = "paused";
        s.lastError = "Paused: not enough credits for the next video. Add credits, then turn the series back on.";
      } else {
        s.failStreak += 1;
        s.lastError = clean(e.message, 240);
      }
    }
  }
}
