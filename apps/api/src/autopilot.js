// Autopilot: watch a YouTube channel or playlist the user owns (or may clip), turn
// every new upload into clips or parts with saved settings, and post them on a
// steady schedule. Checking costs nothing (YouTube's public feed); each video is
// a normal project, so credits, plan rules and limits apply as usual.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_DIR } from "./paths.js";
import { planSeries, CADENCES } from "./publish/series.js";

const FILE = path.join(DATA_DIR, "autopilots.json");
export const MAX_PER_USER = 3;
export const CHECK_MS = 20 * 60_000;           // how often each source is checked
const RUNS_KEPT = 30;
const SEEN_KEPT = 200;
const HOUR = 3600_000;

export class AutopilotError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------------------------------------------------------------- pure helpers

const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);

/** What kind of YouTube link this is, without fetching anything. */
export function parseSourceUrl(raw) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch { throw new AutopilotError(400, "Paste a link to a YouTube channel or playlist."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new AutopilotError(400, "Paste a link to a YouTube channel or playlist.");
  if (!YT_HOSTS.has(u.hostname.toLowerCase())) throw new AutopilotError(400, "Autopilot watches YouTube channels and playlists. Paste a youtube.com link.");
  const list = u.searchParams.get("list");
  if (list && /^[A-Za-z0-9_-]{10,64}$/.test(list)) return { kind: "playlist", id: list };
  const ch = /^\/channel\/(UC[A-Za-z0-9_-]{22})/.exec(u.pathname);
  if (ch) return { kind: "channel", id: ch[1] };
  const named = /^\/(@[A-Za-z0-9._-]{2,100}|c\/[A-Za-z0-9._-]{1,100}|user\/[A-Za-z0-9._-]{1,100})/.exec(u.pathname);
  if (named) return { kind: "channel", id: null, page: `https://www.youtube.com/${named[1]}` };
  throw new AutopilotError(400, "That link isn't a channel or playlist. Use the channel's page (youtube.com/@name) or a playlist link.");
}

export const feedUrl = (src) =>
  `https://www.youtube.com/feeds/videos.xml?${src.kind === "playlist" ? "playlist_id" : "channel_id"}=${encodeURIComponent(src.id)}`;

const unxml = (s) => String(s || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();

/** YouTube's Atom feed -> { title, videos: [{ videoId, title, published }] } (newest first). */
export function parseFeed(xml) {
  const text = String(xml || "");
  const head = text.split("<entry>")[0];
  const title = unxml(/<title>([\s\S]*?)<\/title>/.exec(head)?.[1]).slice(0, 120);
  const videos = [];
  for (const m of text.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const videoId = /<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/.exec(e)?.[1];
    if (!videoId) continue;
    videos.push({
      videoId,
      title: unxml(/<title>([\s\S]*?)<\/title>/.exec(e)?.[1]).slice(0, 150),
      published: Date.parse(/<published>([^<]+)<\/published>/.exec(e)?.[1] || "") || 0,
    });
  }
  videos.sort((a, b) => b.published - a.published);
  return { title, videos };
}

/**
 * The next `count` posting times: anchor + k * everyHours, strictly after `after`.
 * Keeps posts at the same times of day the user picked.
 */
export function nextSlots({ anchor, everyHours, after, count }) {
  const gap = everyHours * HOUR;
  let k = Math.max(0, Math.ceil((after - anchor) / gap));
  if (anchor + k * gap <= after) k += 1;
  return Array.from({ length: count }, (_, i) => anchor + (k + i) * gap);
}

/** Which posts to make for a finished project. */
export function postsFor(ap, project, now = Date.now()) {
  const ready = (project.clips || []).filter((c) => c.status !== "failed");
  if (!ready.length) return [];
  const after = Math.max(now + 20 * 60_000, ap.lastSlotAt || 0);
  if (ap.mode === "parts") {
    const [first] = nextSlots({ anchor: ap.post.anchor, everyHours: ap.post.everyHours, after, count: 1 });
    return planSeries({
      clips: ready, start: first, everyHours: ap.post.everyHours, baseTitle: project.source?.title || "",
      hashtags: ap.post.hashtags || [], timeZone: ap.post.timeZone,
    }).map((s) => ({ clipId: s.clipId, scheduleAt: s.scheduleAt, title: s.title, description: s.description, hashtags: s.hashtags }));
  }
  const best = [...ready].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, ap.post.perVideo);
  const slots = nextSlots({ anchor: ap.post.anchor, everyHours: ap.post.everyHours, after, count: best.length });
  return best.map((c, i) => ({ clipId: c.id, scheduleAt: slots[i] }));
}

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

export const view = (ap) => ap && ({
  id: ap.id, name: ap.name, status: ap.status, source: ap.source, mode: ap.mode, post: ap.post,
  settings: ap.settings, maxPerDay: ap.maxPerDay, lastCheckAt: ap.lastCheckAt || null, nextCheckAt: ap.status === "active" ? (ap.lastCheckAt || 0) + CHECK_MS : null,
  lastError: ap.lastError || null, runs: (ap.runs || []).slice(0, RUNS_KEPT), createdAt: ap.createdAt,
});

const cleanText = (s, n) => String(s || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

export class Autopilots {
  constructor({ fetchText = defaultFetch } = {}) {
    this.list = load();
    this.fetchText = fetchText;
    this.busy = false;
  }

  persist() { save(this.list); }
  mine(ownerId) { return this.list.filter((a) => a.ownerId === ownerId).sort((a, b) => b.createdAt - a.createdAt); }
  get(id, ownerId) { return this.list.find((a) => a.id === id && a.ownerId === ownerId) || null; }

  /** Find the channel's id and name from its link. */
  async resolve(url) {
    const src = parseSourceUrl(url);
    if (!src.id) {
      const html = await this.fetchText(src.page);
      const id = /"(?:externalId|channelId)":"(UC[A-Za-z0-9_-]{22})"/.exec(html)?.[1]
        || /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/.exec(html)?.[1];
      if (!id) throw new AutopilotError(400, "Couldn't find that channel. Check the link, or use the channel's /channel/UC... address.");
      src.id = id;
    }
    let feed;
    try { feed = parseFeed(await this.fetchText(feedUrl(src))); } catch { feed = null; }
    if (!feed) throw new AutopilotError(400, "YouTube didn't return that channel's videos. Check the link and try again.");
    return { kind: src.kind, id: src.id, title: feed.title || (src.kind === "playlist" ? "Playlist" : "Channel"), latest: feed.videos[0] || null, seen: feed.videos.map((v) => v.videoId) };
  }

  /** body: { url, name, mode, settings, accountIds, everyHours, anchor, perVideo, maxPerDay, privacy, hashtags, timeZone, rights, startWithLatest } */
  async create(user, body, { accountOk }) {
    if (!body.rights) throw new AutopilotError(400, "Confirm that you own this channel or have permission to clip it.");
    if (this.mine(user.id).length >= MAX_PER_USER) throw new AutopilotError(429, `You can run up to ${MAX_PER_USER} autopilots.`);
    const ids = Array.isArray(body.accountIds) ? [...new Set(body.accountIds.map(String))].slice(0, 5) : [];
    if (!ids.length) throw new AutopilotError(400, "Pick at least one channel to post to.");
    for (const id of ids) if (!accountOk(id)) throw new AutopilotError(400, "One of those channels isn't connected any more.");
    const everyHours = Number(body.everyHours) || 24;
    if (!CADENCES[everyHours]) throw new AutopilotError(400, "Pick how often to post.");
    const anchor = Number(new Date(body.anchor));
    if (!Number.isFinite(anchor)) throw new AutopilotError(400, "Pick the time of day for the first post.");
    const mode = body.mode === "parts" ? "parts" : "clips";
    const src = await this.resolve(body.url);
    if (this.mine(user.id).some((a) => a.source.id === src.id)) throw new AutopilotError(409, "You already have an autopilot on that channel.");
    const now = Date.now();
    const ap = {
      id: `ap_${crypto.randomBytes(8).toString("hex")}`,
      ownerId: user.id,
      name: cleanText(body.name, 60) || src.title,
      status: "active",
      source: { kind: src.kind, id: src.id, title: src.title },
      mode,
      settings: body.settings && typeof body.settings === "object" ? body.settings : {},
      post: {
        accountIds: ids, everyHours, anchor, timeZone: cleanText(body.timeZone, 64) || undefined,
        perVideo: Math.min(6, Math.max(1, parseInt(body.perVideo, 10) || 3)),
        privacy: ["public", "unlisted", "private"].includes(body.privacy) ? body.privacy : "public",
        hashtags: (Array.isArray(body.hashtags) ? body.hashtags : []).map((h) => cleanText(h, 40)).filter(Boolean).slice(0, 10),
      },
      maxPerDay: Math.min(4, Math.max(1, parseInt(body.maxPerDay, 10) || 1)),
      rightsConfirmedAt: now,
      seen: src.seen.slice(0, SEEN_KEPT),
      runs: [],
      lastCheckAt: now,
      lastSlotAt: 0,
      createdAt: now,
    };
    // Optionally start with the newest video already on the channel.
    if (body.startWithLatest && src.latest) ap.runs.unshift(this.newRun(src.latest));
    this.list.push(ap);
    this.persist();
    return ap;
  }

  newRun(v) {
    return { videoId: v.videoId, title: v.title, url: `https://www.youtube.com/watch?v=${v.videoId}`, status: "waiting", at: Date.now(), projectId: null, posts: 0, note: null };
  }

  update(user, id, patch) {
    const ap = this.get(id, user.id);
    if (!ap) throw new AutopilotError(404, "Autopilot not found.");
    if (patch.status === "active" || patch.status === "paused") {
      ap.status = patch.status;
      if (patch.status === "active") { ap.lastError = null; ap.lastCheckAt = 0; }
    }
    if (patch.name !== undefined) ap.name = cleanText(patch.name, 60) || ap.name;
    if (patch.perVideo !== undefined) ap.post.perVideo = Math.min(6, Math.max(1, parseInt(patch.perVideo, 10) || ap.post.perVideo));
    if (patch.maxPerDay !== undefined) ap.maxPerDay = Math.min(4, Math.max(1, parseInt(patch.maxPerDay, 10) || ap.maxPerDay));
    if (patch.everyHours !== undefined && CADENCES[Number(patch.everyHours)]) ap.post.everyHours = Number(patch.everyHours);
    if (patch.privacy && ["public", "unlisted", "private"].includes(patch.privacy)) ap.post.privacy = patch.privacy;
    if (patch.anchor !== undefined && Number.isFinite(Number(new Date(patch.anchor)))) ap.post.anchor = Number(new Date(patch.anchor));
    if (patch.settings && typeof patch.settings === "object") {
      const STYLES = ["bold_center", "karaoke", "clean_lower", "boxed", "bold_yellow", "neon", "minimal", "impact"];
      if (STYLES.includes(patch.settings.captionStyle)) ap.settings.captionStyle = patch.settings.captionStyle;
      if (typeof patch.settings.coldOpen === "boolean") ap.settings.coldOpen = patch.settings.coldOpen;
      if (["off", "light", "more"].includes(patch.settings.broll)) ap.settings.broll = patch.settings.broll;
    }
    this.persist();
    return ap;
  }

  remove(user, id) {
    const before = this.list.length;
    this.list = this.list.filter((a) => !(a.id === id && a.ownerId === user.id));
    if (this.list.length === before) throw new AutopilotError(404, "Autopilot not found.");
    this.persist();
  }

  /**
   * One pass over every autopilot. deps:
   *   loadUser(id) -> user | null
   *   startProject(user, ap, run) -> { id } | { wait: true }   (throws with .status/.message on refusal)
   *   getProject(id) -> project | null
   *   schedule(user, ap, project, posts) -> number of posts created
   */
  async tick(deps, now = Date.now()) {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const ap of this.list) {
        try { await this.step(ap, deps, now); } catch (e) { ap.lastError = cleanText(e.message, 240); }
      }
      this.persist();
    } finally {
      this.busy = false;
    }
  }

  async step(ap, deps, now) {
    // 1) Finished videos: schedule their posts.
    for (const run of ap.runs.filter((r) => r.status === "making")) {
      const p = deps.getProject(run.projectId);
      if (!p) { Object.assign(run, { status: "failed", note: "The project was deleted." }); continue; }
      if (p.status === "done") {
        const user = await deps.loadUser(ap.ownerId);
        if (!user) continue;
        const posts = postsFor(ap, p, now);
        if (!posts.length) { Object.assign(run, { status: "failed", note: "No clips came out of this video." }); continue; }
        run.posts = await deps.schedule(user, ap, p, posts);
        run.firstPostAt = posts[0].scheduleAt;
        ap.lastSlotAt = Math.max(ap.lastSlotAt || 0, ...posts.map((x) => x.scheduleAt));
        run.status = "scheduled";
      } else if (["error", "canceled"].includes(p.status)) {
        Object.assign(run, { status: "failed", note: cleanText(p.error || "The video couldn't be processed.", 200) });
      }
    }
    if (ap.status !== "active") return;

    // 2) New uploads.
    if (now - (ap.lastCheckAt || 0) >= CHECK_MS) {
      ap.lastCheckAt = now;
      const feed = parseFeed(await this.fetchText(feedUrl(ap.source)));
      const seen = new Set(ap.seen);
      const fresh = feed.videos.filter((v) => !seen.has(v.videoId)).reverse(); // oldest first
      for (const v of fresh) ap.runs.unshift(this.newRun(v));
      ap.seen = [...fresh.map((v) => v.videoId).reverse(), ...ap.seen].slice(0, SEEN_KEPT);
      ap.runs = ap.runs.slice(0, RUNS_KEPT);
      ap.lastError = null;
    }

    // 3) Start the oldest waiting video: one at a time, within the daily cap.
    if (ap.runs.some((r) => r.status === "making")) return;
    const startedToday = ap.runs.filter((r) => r.startedAt && now - r.startedAt < 24 * HOUR).length;
    if (startedToday >= ap.maxPerDay) return;
    const run = [...ap.runs].reverse().find((r) => r.status === "waiting");
    if (!run) return;
    const user = await deps.loadUser(ap.ownerId);
    if (!user) return;
    try {
      const r = await deps.startProject(user, ap, run);
      if (r?.wait) return; // the user has other videos processing; try next pass
      Object.assign(run, { status: "making", projectId: r.id, startedAt: now });
    } catch (e) {
      Object.assign(run, { status: "failed", note: cleanText(e.message, 200) });
      if (e.status === 402) { // out of credits: stop until the user tops up
        ap.status = "paused";
        ap.lastError = "Paused: not enough credits for the next video. Add credits, then turn autopilot back on.";
      }
    }
  }
}

async function defaultFetch(url) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; RinDrow autopilot)", "Accept-Language": "en" }, redirect: "follow", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new AutopilotError(502, `YouTube answered ${res.status}.`);
  const text = await res.text();
  return text.slice(0, 3_000_000);
}
