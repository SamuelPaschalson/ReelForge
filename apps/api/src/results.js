// Results: how posts did, read back from the platform. YouTube for now:
//   * views, likes, comments from the YouTube Data API (the youtube.readonly scope we
//     already have; 1 quota unit per 50 videos);
//   * how much of each video people watched (average view %, average view time) from
//     the YouTube Analytics API, when the channel granted yt-analytics.readonly
//     (asked for on new connections; older connections just don't get it).
// No AI and no RinDrow cost. Stats are refreshed at most every 6 hours per post,
// for posts from the last 90 days. YouTube API data is never kept more than 30 days
// without a refresh, and goes when the channel is disconnected (expireStats).
import { accounts } from "./publish/accounts.js";
import { providerFor } from "./publish/service.js";

const H = 3600_000;
const DAY = 24 * H;
const YT = "https://www.googleapis.com/youtube/v3/videos";
const YTA = "https://youtubeanalytics.googleapis.com/v2/reports";
export const ANALYTICS_SCOPE = "https://www.googleapis.com/auth/yt-analytics.readonly";
export const STALE_MS = 6 * H;
export const WINDOW_MS = 90 * DAY;
export const KEEP_MS = 30 * DAY;
const LIVE = new Set(["published", "scheduled_remote"]);

async function getJson(url, token) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body?.error?.message || `HTTP ${res.status}`), { status: res.status });
  return body;
}

export async function freshToken(account) {
  let tok = accounts.tokens(account);
  const provider = providerFor(account.platform);
  if (provider?.refresh && tok?.expires_at && tok.expires_at < Date.now() + 120_000) {
    tok = await provider.refresh(tok);
    await accounts.setTokens(account, tok);
  }
  return tok;
}

const ymd = (t) => new Date(t).toISOString().slice(0, 10);

/** Posts whose numbers are due for a refresh. */
export function dueJobs(jobs, { now = Date.now(), ownerId = null, force = false } = {}) {
  return jobs.filter((j) => j.platform === "youtube" && LIVE.has(j.status) && j.result?.remoteId
    && (!ownerId || j.ownerId === ownerId)
    && now - (j.createdAt || 0) < WINDOW_MS
    && (force || !j.stats || now - (j.stats.at || 0) >= STALE_MS));
}

/** Drop stats that are over 30 days old or whose channel is no longer connected. */
export function expireStats(publisher, { now = Date.now(), accountOk = (id) => accounts.get(id)?.status === "ok" } = {}) {
  let n = 0;
  for (const j of publisher.jobs) {
    if (!j.stats) continue;
    if (now - (j.stats.at || 0) > KEEP_MS || !accountOk(j.accountId)) { publisher.update(j, { stats: null }); n += 1; }
  }
  return n;
}

/**
 * Refresh stats. deps: { publisher, getJsonFn?, tokenFn?, now? }. Returns { updated, accounts, errors }.
 */
export async function refreshStats({ publisher, ownerId = null, force = false, now = Date.now(), getJsonFn = getJson, tokenFn = freshToken }) {
  if (!ownerId) expireStats(publisher, { now });
  const due = dueJobs(publisher.jobs, { now, ownerId, force });
  const byAccount = new Map();
  for (const j of due) {
    if (!byAccount.has(j.accountId)) byAccount.set(j.accountId, []);
    byAccount.get(j.accountId).push(j);
  }
  let updated = 0;
  const errors = [];
  for (const [accountId, list] of byAccount) {
    const account = accounts.get(accountId);
    if (!account || account.status !== "ok") continue;
    let tok;
    try { tok = await tokenFn(account); } catch (e) { errors.push(`${account.name}: ${e.message}`); continue; }
    const stats = new Map();
    for (let i = 0; i < list.length; i += 50) {
      const ids = list.slice(i, i + 50).map((j) => j.result.remoteId);
      try {
        const data = await getJsonFn(`${YT}?part=statistics&id=${ids.map(encodeURIComponent).join(",")}`, tok.access_token);
        for (const it of data.items || []) {
          const s = it.statistics || {};
          stats.set(it.id, { views: Number(s.viewCount || 0), likes: Number(s.likeCount || 0), comments: Number(s.commentCount || 0) });
        }
      } catch (e) {
        errors.push(`${account.name}: ${e.message}`);
      }
    }
    // Watch time, when the channel allowed it. Analytics lag by a day or two.
    if (String(tok.scope || "").includes("yt-analytics")) {
      const since = Math.min(...list.map((j) => j.createdAt || now));
      for (let i = 0; i < list.length; i += 200) {
        const ids = list.slice(i, i + 200).map((j) => j.result.remoteId);
        try {
          const q = new URLSearchParams({
            ids: "channel==MINE", startDate: ymd(since - DAY), endDate: ymd(now),
            metrics: "views,averageViewPercentage,averageViewDuration", dimensions: "video", filters: `video==${ids.join(",")}`,
          });
          const data = await getJsonFn(`${YTA}?${q}`, tok.access_token);
          for (const row of data.rows || []) {
            const [id, , pct, dur] = row;
            const cur = stats.get(id) || {};
            stats.set(id, { ...cur, avgViewPct: Math.round(Number(pct) * 10) / 10, avgViewS: Math.round(Number(dur)) });
          }
        } catch (e) {
          errors.push(`${account.name} watch time: ${e.message}`);
        }
      }
    }
    for (const j of list) {
      const s = stats.get(j.result.remoteId);
      if (!s) continue;
      publisher.update(j, { stats: { ...j.stats, ...s, at: now } });
      updated += 1;
    }
  }
  return { updated, accounts: byAccount.size, errors };
}

/** A post as the Results page shows it. */
export function postView(j) {
  return {
    id: j.id, projectId: j.projectId, clipId: j.clipId, platform: j.platform, accountName: j.accountName,
    title: j.title || j.clipTitle, url: j.result?.url || null, createdAt: j.createdAt, scheduleAt: j.scheduleAt || null,
    duration: j.duration, features: j.features || null, series: j.series || null, autopilot: j.autopilot || null,
    views: j.stats?.views ?? null, likes: j.stats?.likes ?? null, comments: j.stats?.comments ?? null,
    avgViewPct: j.stats?.avgViewPct ?? null, avgViewS: j.stats?.avgViewS ?? null, statsAt: j.stats?.at || null,
  };
}
