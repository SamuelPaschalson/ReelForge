// Publishing service: OAuth connect, publish jobs, scheduler, retries.
//
// Job lifecycle
//   scheduled -> queued -> uploading -> processing -> published | inbox | scheduled_remote
//                     \-> retrying (transient error, exponential backoff) -> uploading ...
//                     \-> failed (permanent error or attempts exhausted) | canceled
//
// Guarantees
//   * at most one post per (clip, account) unless the caller explicitly asks
//     for a duplicate (dedupe key), plus Idempotency-Key replay on the endpoint
//   * every platform-side id is persisted before the next network step, and
//     retries reconcile against it (see each adapter), no double posts after
//     a crash or a timeout
//   * jobs live in MySQL (publish_jobs, write-through); in-flight ones resume
//     as "retrying" after a restart. Every job belongs to one user (ownerId).
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";

import { config } from "../config.js";
import { PROJECTS_DIR } from "../paths.js";
import { q } from "../db.js";
import { accounts } from "./accounts.js";
import { PublishError } from "./http.js";
import youtube, { isYouTubeShort } from "./youtube.js";
import tiktok from "./tiktok.js";
import meta from "./meta.js";

const PROVIDERS = { youtube, tiktok, meta };
const TARGETS = { youtube, tiktok, instagram: meta.targets.instagram, facebook: meta.targets.facebook };
const PROVIDER_OF = { youtube: "youtube", tiktok: "tiktok", instagram: "meta", facebook: "meta" };
const TERMINAL = new Set(["published", "inbox", "scheduled_remote", "failed", "canceled"]);
const POLL_MS = 15_000;
const MAX_POLLS = 160; // ~40 min of platform-side processing

export const PLATFORMS = Object.keys(TARGETS);

export function providerFor(name) {
  return PROVIDERS[name] || null;
}

export function providersView() {
  return Object.values(PROVIDERS).map((p) => ({
    id: p.platform, label: p.label, configured: p.configured(), setupHint: p.configured() ? null : p.setupHint,
    targets: p.platform === "meta" ? ["instagram", "facebook"] : [p.platform],
  }));
}

export function redirectUri(provider) {
  return `${config.publicBaseUrl}/api/auth/${provider}/callback`;
}

// --- platform limits in plain words ------------------------------------------
const isLimitError = (m = "") => /exceeded the number of videos|uploadLimitExceeded|quota/i.test(m);
export function friendlyPublishError(m = "") {
  if (/exceeded the number of videos|uploadLimitExceeded/i.test(m)) {
    return "YouTube's daily upload limit for this channel is reached. Verify the channel at youtube.com/verify to raise it, or try again in about 24 hours.";
  }
  if (/quota/i.test(m)) return "Today's YouTube upload allowance is used up. Try again tomorrow.";
  return m;
}

// --- caption composition per platform --------------------------------------
export function composeText(platform, { title, description, hashtags = [] }, clip = {}) {
  const tags = hashtags.filter(Boolean).map((h) => (h.startsWith("#") ? h : `#${h}`));
  const t = (title || clip.title || "").trim();
  const d = (description || "").trim();
  if (platform === "youtube") {
    let yt = t || "New clip";
    if (isYouTubeShort(clip) && !/#shorts/i.test(yt) && yt.length <= 92) yt = `${yt} #Shorts`;
    return { title: yt.slice(0, 100), description: [d, tags.join(" ")].filter(Boolean).join("\n\n").slice(0, 4900) };
  }
  const caption = [t, d, tags.join(" ")].filter(Boolean).join("\n\n").slice(0, 2200);
  return { title: t, description: d, caption };
}

// --- OAuth state (CSRF protection for the connect flow) ----------------------
const oauthStates = new Map();

export function startOAuth(providerId, ownerId) {
  const p = PROVIDERS[providerId];
  if (!p) throw new PublishError("Unknown platform.");
  if (!p.configured()) throw new PublishError(p.setupHint);
  const state = crypto.randomBytes(18).toString("base64url");
  oauthStates.set(state, { provider: providerId, ownerId, at: Date.now() });
  for (const [k, v] of oauthStates) if (Date.now() - v.at > 15 * 60_000) oauthStates.delete(k);
  return p.authUrl({ state, redirectUri: redirectUri(providerId) });
}

export async function finishOAuth(providerId, { code, state, error }) {
  const saved = oauthStates.get(state);
  oauthStates.delete(state);
  if (!saved || saved.provider !== providerId) throw new PublishError("This sign-in link expired or was tampered with. Try connecting again.");
  if (error) throw new PublishError(`Sign-in was cancelled (${error}).`);
  if (!code) throw new PublishError("The platform didn't return an authorization code.");
  const p = PROVIDERS[providerId];
  const records = await p.connect({ code, redirectUri: redirectUri(providerId) });
  const linked = [];
  for (const r of records) linked.push(await accounts.upsert(saved.ownerId, r));
  return linked;
}

// --- jobs ------------------------------------------------------------------
class PublishService extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(500);
    this.jobs = [];
    this.busy = false;
    this.timer = null;
  }

  async load() {
    const rows = await q(`SELECT data FROM publish_jobs ORDER BY created_at`);
    this.jobs = rows.map((r) => (typeof r.data === "string" ? JSON.parse(r.data) : r.data));
    for (const j of this.jobs) {
      if (j.status === "uploading" || j.status === "processing") {
        j.status = "retrying"; // resume after restart; adapters reconcile remote state
        j.nextAttemptAt = Date.now() + 5_000;
        log(j, "Server restarted, resuming");
        await this.persist(j);
      }
    }
    return this.jobs.length;
  }

  start() {
    this.timer = setInterval(() => this.tick().catch((e) => console.warn(`[publish] tick: ${e.message}`)), config.publish.tickMs);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
  }

  async persist(j) {
    try {
      await q(
        `INSERT INTO publish_jobs (id, owner_id, project_id, status, next_attempt_at, data, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE status=VALUES(status), next_attempt_at=VALUES(next_attempt_at), data=VALUES(data), updated_at=VALUES(updated_at)`,
        [j.id, j.ownerId, j.projectId, j.status, j.nextAttemptAt || null, JSON.stringify(j), j.createdAt, j.updatedAt],
      );
    } catch (e) {
      console.warn(`[publish] persist ${j.id} failed: ${e.message}`);
    }
  }

  forgetOwner(ownerId) {
    this.jobs = this.jobs.filter((j) => j.ownerId !== ownerId);
  }

  view(j) {
    const { remote, dedupeKey, ...rest } = j;
    return rest;
  }

  list({ ownerId, projectId } = {}) {
    return this.jobs
      .filter((j) => j.ownerId === ownerId && (!projectId || j.projectId === projectId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((j) => this.view(j));
  }

  get(id, ownerId) {
    return this.jobs.find((j) => j.id === id && (ownerId === undefined || j.ownerId === ownerId)) || null;
  }

  update(j, patch) {
    Object.assign(j, patch, { updatedAt: Date.now() });
    this.persist(j);
    this.emit("change", this.view(j));
  }

  clipFile(projectId, clipId) {
    const f = path.join(PROJECTS_DIR, projectId, "clips", `${clipId}.mp4`);
    return fs.existsSync(f) ? f : null;
  }

  // targets: [{ accountId, title, description, hashtags, privacy, scheduleAt, tiktokMode }]
  create({ ownerId, projectId, clip, targets, allowDuplicate = false }) {
    const created = [];
    for (const t of targets) {
      const account = accounts.getOwned(t.accountId, ownerId);
      if (!account) throw new PublishError(`Unknown account ${t.accountId}.`);
      const target = TARGETS[account.platform];
      const dedupeKey = crypto.createHash("sha256")
        .update(`${projectId}|${clip.id}|${account.id}|${allowDuplicate ? crypto.randomUUID() : ""}`)
        .digest("hex").slice(0, 32);
      const existing = this.jobs.find((j) => j.dedupeKey === dedupeKey && j.status !== "canceled" && j.status !== "failed");
      if (existing) {
        created.push({ ...this.view(existing), deduplicated: true });
        continue;
      }
      if (target.privacyOptions?.length && t.privacy && !target.privacyOptions.includes(t.privacy)) {
        throw new PublishError(`Privacy "${t.privacy}" isn't valid for ${target.label}.`);
      }
      const scheduleAt = t.scheduleAt ? Number(new Date(t.scheduleAt)) : null;
      if (scheduleAt && Number.isNaN(scheduleAt)) throw new PublishError("Invalid schedule time.");
      const now = Date.now();
      const j = {
        id: `pub_${crypto.randomBytes(8).toString("hex")}`,
        ownerId,
        dedupeKey,
        projectId,
        clipId: clip.id,
        clipTitle: clip.title || clip.id,
        accountId: account.id,
        platform: account.platform,
        accountName: account.name,
        title: (t.title ?? clip.title ?? "").slice(0, 150),
        description: (t.description ?? clip.description ?? "").slice(0, 2000),
        hashtags: (t.hashtags ?? clip.hashtags ?? []).slice(0, 15),
        // YouTube keyword tags (plain words, distinct from caption hashtags).
        tags: (Array.isArray(t.tags) ? t.tags : [])
          .map((s) => String(s).replace(/^#/, "").trim())
          .filter(Boolean)
          .slice(0, 20),
        privacy: t.privacy || target.defaultPrivacy || null,
        tiktokMode: account.platform === "tiktok" ? (t.tiktokMode === "direct" ? "direct" : "draft") : undefined,
        aspect: clip.aspect,
        duration: clip.duration,
        // YouTube schedules natively (publishAt), so upload right away.
        scheduleAt,
        status: scheduleAt && scheduleAt > now && account.platform !== "youtube" ? "scheduled" : "queued",
        attempts: 0,
        polls: 0,
        nextAttemptAt: account.platform === "youtube" ? now : (scheduleAt || now),
        remote: {},
        result: null,
        error: null,
        history: [],
        createdAt: now,
        updatedAt: now,
      };
      log(j, j.status === "scheduled" ? `Scheduled for ${new Date(scheduleAt).toLocaleString()}` : "Queued");
      this.jobs.push(j);
      this.persist(j);
      created.push(this.view(j));
      this.emit("change", this.view(j));
    }
    setImmediate(() => this.tick().catch(() => {}));
    return created;
  }

  cancel(id, ownerId) {
    const j = this.get(id, ownerId);
    if (!j) return null;
    if (TERMINAL.has(j.status)) return j;
    if (j.status === "uploading") throw new PublishError("This post is uploading right now and can't be canceled.");
    log(j, "Canceled");
    this.update(j, { status: "canceled" });
    return j;
  }

  retry(id, ownerId) {
    const j = this.get(id, ownerId);
    if (!j) return null;
    if (!["failed", "canceled"].includes(j.status)) return j;
    log(j, "Retry requested");
    this.update(j, { status: "queued", attempts: 0, polls: 0, error: null, nextAttemptAt: Date.now() });
    setImmediate(() => this.tick().catch(() => {}));
    return j;
  }

  async tick() {
    if (this.busy) return;
    const now = Date.now();
    const due = this.jobs
      .filter((j) => ["queued", "scheduled", "retrying", "processing"].includes(j.status) && (j.nextAttemptAt || 0) <= now)
      .sort((a, b) => (a.nextAttemptAt || 0) - (b.nextAttemptAt || 0))[0];
    if (!due) return;
    this.busy = true;
    try {
      await this.run(due);
    } finally {
      this.busy = false;
    }
    setImmediate(() => this.tick().catch(() => {}));
  }

  async run(j) {
    const account = accounts.getOwned(j.accountId, j.ownerId);
    if (!account) {
      log(j, "Account was disconnected");
      return this.update(j, { status: "failed", error: "The account was disconnected." });
    }
    const file = this.clipFile(j.projectId, j.clipId);
    if (!file) return this.update(j, { status: "failed", error: "The clip file no longer exists." });

    const target = TARGETS[j.platform];
    const provider = PROVIDERS[PROVIDER_OF[j.platform]];
    const polling = j.status === "processing";
    const ctx = {
      job: j,
      account,
      file,
      size: fs.statSync(file).size,
      duration: j.duration,
      text: composeText(j.platform, j, { title: j.clipTitle, aspect: j.aspect, duration: j.duration }),
      tokens: async () => accounts.tokens(account),
      accessToken: async () => {
        let tok = accounts.tokens(account);
        if (provider.refresh && tok.expires_at && tok.expires_at < Date.now() + 120_000) {
          tok = await provider.refresh(tok);
          await accounts.setTokens(account, tok);
        }
        return tok.access_token;
      },
      save: async (patch) => {
        j.remote = { ...j.remote, ...patch };
        this.update(j, {});
      },
    };

    try {
      let res;
      if (polling && target.poll) {
        res = await target.poll(ctx);
      } else {
        this.update(j, { status: "uploading", attempts: j.attempts + 1 });
        log(j, `Uploading to ${target.label} (attempt ${j.attempts})`);
        res = await target.publish(ctx);
      }
      if (res.status === "processing") {
        if (j.polls >= MAX_POLLS) throw new PublishError("Timed out waiting for the platform to process the video.");
        if (!polling) log(j, "Uploaded, platform is processing");
        return this.update(j, { status: "processing", polls: j.polls + 1, nextAttemptAt: Date.now() + POLL_MS });
      }
      const label = { published: "Published", inbox: "Sent to inbox", scheduled_remote: "Scheduled on platform" }[res.status] || res.status;
      log(j, res.note ? `${label}: ${res.note}` : label);
      if (account.status !== "ok") accounts.setStatus(account, "ok");
      return this.update(j, { status: res.status, result: { url: res.url || null, remoteId: res.remoteId || null, note: res.note || null }, error: null });
    } catch (e) {
      const err = e instanceof PublishError ? e : new PublishError(e.message, { transient: true });
      const limit = isLimitError(err.message);
      err.message = friendlyPublishError(err.message);
      // A daily limit is not a broken connection: don't ask the user to reconnect.
      if (!limit && (err.status === 401 || err.status === 403)) accounts.setStatus(account, "error", err.message);
      const attempts = j.attempts;
      if (err.transient && attempts < config.publish.maxAttempts) {
        const delay = Math.min(30 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));
        log(j, `Temporary problem: ${err.message}. Retrying in ${Math.round(delay / 1000)}s`);
        return this.update(j, { status: "retrying", error: err.message, nextAttemptAt: Date.now() + delay });
      }
      log(j, `Failed: ${err.message}`);
      return this.update(j, { status: "failed", error: err.message });
    }
  }
}

function log(j, msg) {
  j.history = [...(j.history || []), { t: Date.now(), msg }].slice(-40);
}

export const publisher = new PublishService();
