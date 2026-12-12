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
  // Use the web base (the domain users browse) so every OAuth redirect lives on
  // one domain — consistent with Google sign-in, matches the Vercel /api proxy,
  // and keeps callback cookies on the same host as the app session.
  return `${config.webBaseUrl}/api/auth/${provider}/callback`;
}

// --- platform rules, checked before any bytes move -----------------------------
// Each platform's published limits for API uploads. A clip that breaks one
// fails at once with a clear reason instead of after a full upload.
const MB = 1024 * 1024;
export function preflight(platform, { duration, aspect, size } = {}) {
  const d = Number(duration) || 0;
  const mins = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : `${Math.round(s)}s`);
  if (d && d < 3) return "Clips need to be at least 3 seconds long to post.";
  if (platform === "facebook") {
    if (d > 90) return `Facebook Reels can be up to 90 seconds; this clip is ${mins(d)}. Trim it in the Edit tab, or post it to another channel.`;
    if (aspect && aspect !== "9:16") return "Facebook Reels must be vertical (9:16). Restyle the clip to 9:16 to post it as a Reel.";
  }
  if (platform === "instagram") {
    if (d > 900) return `Instagram Reels can be up to 15 minutes; this clip is ${mins(d)}.`;
    if (size && size > 1024 * MB) return "Instagram accepts videos up to 1 GB.";
  }
  if (platform === "tiktok") {
    if (d > 600) return `TikTok uploads from apps can be up to 10 minutes; this clip is ${mins(d)}.`;
    if (size && size > 4096 * MB) return "TikTok accepts videos up to 4 GB.";
  }
  if (platform === "youtube" && size && size > 256 * 1024 * MB) return "YouTube accepts videos up to 256 GB.";
  return null;
}

// Known platform errors -> what happened and what to do. `reconnect` marks the
// ones only a fresh login fixes; limits never ask the user to reconnect.
const RECONNECT = "Reconnect this account in Channels, then try again.";
export function explainPublishError(err = {}) {
  const m = String(err.message || "");
  const code = err.code;
  const sub = err.subcode;
  // Our own login messages already name the right platform: keep them as written.
  if (code === "login_expired") return { msg: m, reconnect: true };
  if (code === "app_config") return { msg: m };
  // YouTube
  if (/exceeded the number of videos|uploadLimitExceeded/i.test(m)) {
    return { msg: "YouTube's daily upload limit for this channel is reached. Verify the channel at youtube.com/verify to raise it, or try again in about 24 hours.", limit: true };
  }
  if (/quotaExceeded|quota/i.test(m) && !/content_publishing/i.test(m)) return { msg: "Today's YouTube upload allowance is used up. Try again tomorrow.", limit: true };
  // TikTok (string codes)
  const tt = {
    spam_risk_too_many_posts: ["TikTok's daily posting limit for this account is reached. Try again tomorrow.", { limit: true }],
    spam_risk_too_many_pending_share: ["This TikTok account has too many videos waiting in its inbox. Post or delete some in the TikTok app, then try again.", { limit: true }],
    spam_risk_user_banned_from_posting: ["TikTok has paused posting for this account. Check notifications in the TikTok app.", { limit: true }],
    reached_active_user_cap: ["RinDrow's TikTok app has reached today's limit of posting accounts while TikTok reviews it. Try again tomorrow.", { limit: true }],
    unaudited_client_can_only_post_to_private_accounts: ["Until TikTok approves RinDrow, direct posts must be private. Choose Send to drafts, or set privacy to Only me.", {}],
    privacy_level_option_mismatch: ["That privacy setting isn't available for this TikTok account. Pick another one.", {}],
    access_token_invalid: [`Your TikTok login has expired. ${RECONNECT}`, { reconnect: true }],
    scope_not_authorized: [`TikTok needs permission to post. ${RECONNECT}`, { reconnect: true }],
    rate_limit_exceeded: ["TikTok is busy right now; RinDrow will retry shortly.", { limit: true, transient: true }],
  }[code];
  if (tt) return { msg: tt[0], ...tt[1] };
  if (/TikTok rejected the video: (\w+)/.test(m)) {
    const reason = m.match(/TikTok rejected the video: (\w+)/)[1];
    const why = {
      file_format_check_failed: "the video format wasn't accepted",
      duration_check_failed: "the clip is too short or too long for this account",
      frame_rate_check_failed: "the frame rate wasn't accepted",
      picture_size_check_failed: "the video size wasn't accepted",
      video_pull_failed: "TikTok couldn't fetch the upload",
      publish_cancelled: "the post was cancelled in TikTok",
      auth_removed: "RinDrow's access was removed in TikTok",
      spam_risk_too_many_posts: "the daily posting limit was reached",
    }[reason];
    if (why) return { msg: `TikTok didn't accept this video: ${why}.`, reconnect: reason === "auth_removed" };
  }
  // Meta (numeric codes + subcodes)
  if (code === 190 || code === 102) return { msg: `Your Facebook login has expired or changed. ${RECONNECT}`, reconnect: true };
  if (code === 10 || code === 200 || (code >= 200 && code <= 299)) return { msg: `Meta needs permission again to post here. ${RECONNECT}`, reconnect: true };
  if (code === 368) return { msg: "Meta has temporarily blocked posting from this account. Check the account in Facebook, then try later.", limit: true };
  if ([4, 17, 32, 613].includes(code)) return { msg: "Meta is limiting requests right now; RinDrow will retry shortly.", limit: true, transient: true };
  if (sub === 2207042 || /content publishing limit/i.test(m)) return { msg: "Instagram's limit of 50 posts a day from apps is reached for this account. Try again tomorrow.", limit: true };
  if (sub === 2207026 || sub === 2207009) return { msg: "Instagram didn't accept the video format. Restyle the clip and try again." };
  if (sub === 2207001 || sub === 2207003) return { msg: "Instagram had a problem processing the video; RinDrow will retry.", transient: true };
  if (sub === 2207020) return { msg: "Instagram's upload session expired; try again." };
  return { msg: m || "Something went wrong while posting." };
}
export const friendlyPublishError = (m = "") => explainPublishError({ message: m }).msg;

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
// What a clip shows and says, to spot near-duplicates across projects.
// The cover the user picked for a clip: { kind: "frame"|"image", t, file } or null.
export function readCover(projectId, clipId) {
  try {
    const dir = path.join(PROJECTS_DIR, projectId, "clips");
    const info = JSON.parse(fs.readFileSync(path.join(dir, `${clipId}.cover.json`), "utf8"));
    const file = path.join(dir, `${clipId}.cover.jpg`);
    return { kind: info.kind === "image" ? "image" : "frame", t: Number.isFinite(info.t) ? info.t : null, file: fs.existsSync(file) ? file : null };
  } catch {
    return null;
  }
}

export function clipSignature(clip, sourceKey) {
  const words = String(clip.transcript || "").toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/).filter(Boolean).slice(0, 160);
  return { src: sourceKey ? String(sourceKey).slice(0, 300) : null, start: Number(clip.start) || 0, end: Number(clip.end) || 0, words: words.join(" ") };
}

function shingles(text) {
  const w = text.split(" ").filter(Boolean);
  const out = new Set();
  for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
  return out;
}

export function isSimilar(a, b) {
  if (a.src && a.src === b.src && a.end > a.start && b.end > b.start) {
    const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
    if (overlap > 0.5 * Math.min(a.end - a.start, b.end - b.start)) return true; // the same moment again
  }
  const x = shingles(a.words || "");
  const y = shingles(b.words || "");
  if (x.size < 8 || y.size < 8) return false;
  let both = 0;
  for (const s of x) if (y.has(s)) both += 1;
  return both / Math.min(x.size, y.size) >= 0.5; // says the same thing
}

const YT_EARLY_MS = 3 * 3600_000; // YouTube uploads start up to 3 h before their publish time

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

  // A live or finished post on this account that shows the same moment or says the same thing.
  similarPost(ownerId, accountId, sig, projectId, clipId) {
    const since = Date.now() - 45 * 86400_000;
    return this.jobs.find((j) => j.ownerId === ownerId && j.accountId === accountId && j.sig
      && !["failed", "canceled"].includes(j.status) && j.createdAt >= since
      && !(j.projectId === projectId && j.clipId === clipId) && isSimilar(sig, j.sig)) || null;
  }

  view(j) {
    const { remote, dedupeKey, sig, ...rest } = j;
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
  create({ ownerId, projectId, clip, targets, allowDuplicate = false, sourceKey = null, features = null }) {
    const created = [];
    const sig = clipSignature(clip, sourceKey);
    if (!allowDuplicate) {
      // Near-duplicates on one channel: YouTube shows both less. Ask before posting.
      for (const t of targets) {
        const twin = this.similarPost(ownerId, t.accountId, sig, projectId, clip.id);
        if (twin) {
          const when = new Date(twin.scheduleAt || twin.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
          throw new PublishError(
            `${twin.accountName} already has a very similar post (${when}): "${(twin.title || twin.clipTitle || "").slice(0, 70)}". `
            + "Near-duplicates make the platform show both to fewer people.", { status: 409, code: "similar" });
        }
      }
    }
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
      const rule = preflight(account.platform, { duration: clip.duration, aspect: clip.aspect });
      const j = {
        id: `pub_${crypto.randomBytes(8).toString("hex")}`,
        ownerId,
        dedupeKey,
        projectId,
        clipId: clip.id,
        clipTitle: clip.title || clip.id,
        sig,
        features, // how the clip was made, for Results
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
        // YouTube schedules natively (publishAt): upload ahead of time, but no more than a few hours
        // early, so a long series doesn't spend the day's upload quota all at once.
        scheduleAt,
        autopilot: t.autopilot ? String(t.autopilot).slice(0, 40) : null,
        series: t.series && typeof t.series === "object"
          ? { id: String(t.series.id).slice(0, 40), part: Number(t.series.part) || null, total: Number(t.series.total) || null }
          : null,
        status: scheduleAt && scheduleAt > now && (account.platform !== "youtube" || scheduleAt > now + YT_EARLY_MS) ? "scheduled" : "queued",
        attempts: 0,
        polls: 0,
        nextAttemptAt: account.platform === "youtube"
          ? (scheduleAt && scheduleAt > now + YT_EARLY_MS ? scheduleAt - YT_EARLY_MS : now)
          : (scheduleAt || now),
        remote: {},
        result: null,
        error: null,
        history: [],
        createdAt: now,
        updatedAt: now,
      };
      if (rule) Object.assign(j, { status: "failed", error: rule, nextAttemptAt: null });
      log(j, rule ? `Not posted: ${rule}` : j.status === "scheduled" ? `Scheduled for ${new Date(scheduleAt).toLocaleString()}` : "Queued");
      this.jobs.push(j);
      this.persist(j);
      created.push(this.view(j));
      this.emit("change", this.view(j));
    }
    setImmediate(() => this.tick().catch(() => {}));
    return created;
  }

  // Every post of a series that hasn't gone out yet.
  cancelSeries(seriesId, ownerId) {
    const out = [];
    for (const j of this.jobs) {
      if (j.ownerId !== ownerId || j.series?.id !== seriesId) continue;
      if (!["scheduled", "queued", "retrying"].includes(j.status)) continue;
      log(j, "Canceled with the rest of the series");
      this.update(j, { status: "canceled" });
      out.push(this.view(j));
    }
    return out;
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

  // A Content ID (or other) claim the user saw on a post, and what they did about it.
  setClaim(id, ownerId, body = {}) {
    const j = this.get(id, ownerId);
    if (!j) return null;
    const STATES = ["claimed", "disputed", "released", "upheld", "accepted", "removed"];
    if (body.status === null || body.status === "none") {
      this.update(j, { claim: null });
      return j;
    }
    if (!STATES.includes(body.status)) throw Object.assign(new Error("Pick what happened with the claim."), { status: 400 });
    const clean = (v, n) => String(v || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) || null;
    const prev = j.claim || {};
    this.update(j, { claim: {
      status: body.status, by: clean(body.by, 120) ?? prev.by ?? null, note: clean(body.note, 400) ?? prev.note ?? null,
      at: prev.at || Date.now(), updatedAt: Date.now(),
    } });
    log(j, `Claim marked: ${body.status}`);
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
    const rule = !polling && !j.remote?.uploaded && preflight(j.platform, { duration: j.duration, aspect: j.aspect, size: fs.statSync(file).size });
    if (rule) {
      log(j, `Not posted: ${rule}`);
      return this.update(j, { status: "failed", error: rule });
    }
    const ctx = {
      job: j,
      account,
      file,
      cover: readCover(j.projectId, j.clipId),
      size: fs.statSync(file).size,
      duration: j.duration,
      text: composeText(j.platform, j, { title: j.clipTitle, aspect: j.aspect, duration: j.duration }),
      tokens: async () => accounts.tokens(account),
      accessToken: async () => {
        let tok = accounts.tokens(account);
        if (provider.refresh && tok.expires_at && tok.expires_at < Date.now() + 120_000) {
          try {
            tok = await provider.refresh(tok);
          } catch (e) {
            if (e.transient) throw e;
            // Keep the platform's real reason (it was hidden before, which made every failure look the same).
            const reason = String(e.body?.error || e.code || "").toLowerCase();
            const detail = String(e.body?.error_description || e.message || "").slice(0, 200);
            console.warn(`[publish] ${target.label} token refresh failed for ${account.id}: ${reason} ${detail}`);
            if (reason === "invalid_client" || reason === "unauthorized_client") {
              throw Object.assign(new PublishError(`RinDrow's ${target.label} app settings need attention (the platform rejected our app keys). An admin needs to check them in Admin > Platforms & keys.`, { status: 401 }), { code: "app_config" });
            }
            const hint = j.platform === "youtube"
              ? " (Google ends app logins after 7 days while RinDrow's Google app is in Testing mode.)"
              : "";
            throw Object.assign(new PublishError(`Your ${target.label} login has expired or was removed${hint}. Reconnect this account in Channels, then try again.`, { status: 401 }), { code: "login_expired" });
          }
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
      const ex = explainPublishError(err);
      err.message = ex.msg;
      if (ex.transient) err.transient = true;
      // Only a broken login asks the user to reconnect; a daily limit never does.
      if (ex.reconnect || (!ex.limit && (err.status === 401 || err.status === 403))) accounts.setStatus(account, "error", err.message);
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
