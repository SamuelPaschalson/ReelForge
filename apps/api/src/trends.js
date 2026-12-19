// Trend radar: what is getting views right now, in the user's lane (niche) or overall.
//   * With a lane: YouTube search.list (q = lane, last 7 days, by view count; 100 quota
//     units) then videos.list for numbers and length (1 unit), ranked by views per hour.
//   * Without a lane: videos.list chart=mostPopular (1 unit).
// Auth: the admin's YOUTUBE_API_KEY, else the user's connected YouTube channel token.
// Results are cached 6 hours per lane + region, so most visits cost nothing.
const YT = "https://www.googleapis.com/youtube/v3";
const H = 3600_000;
export const TRENDS_TTL = 6 * H;
const cache = new Map(); // key -> { at, items }
const CACHE_MAX = 500;

/** "PT1H2M3S" -> 3723 seconds. */
export function isoSeconds(d) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(d || ""));
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

/** Search words for a lane: "true crime" + "cold cases, unsolved" -> "true crime|cold cases|unsolved". */
export function laneQuery(lane, keywords = "") {
  const words = [lane, ...String(keywords || "").split(",")].map((w) => w.trim()).filter(Boolean);
  return [...new Set(words)].slice(0, 5).join("|");
}

/** videos.list items -> rows the page shows, best first (views per hour). */
export function rankVideos(items, now = Date.now(), limit = 15) {
  return (items || []).map((v) => {
    const views = Number(v.statistics?.viewCount || 0);
    const published = Date.parse(v.snippet?.publishedAt || "") || now;
    const hours = Math.max(1, (now - published) / H);
    const seconds = isoSeconds(v.contentDetails?.duration);
    const thumbs = v.snippet?.thumbnails || {};
    return {
      id: v.id,
      title: v.snippet?.title || "",
      channel: v.snippet?.channelTitle || "",
      about: String(v.snippet?.description || "").replace(/\s+/g, " ").slice(0, 300),
      views,
      perHour: Math.round(views / hours),
      publishedAt: published,
      seconds,
      short: seconds > 0 && seconds <= 180,
      thumb: (thumbs.medium || thumbs.high || thumbs.default || {}).url || "",
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`,
    };
  }).filter((r) => r.id && r.title).sort((a, b) => b.perHour - a.perHour).slice(0, limit);
}

async function ytGet(path, params, auth, fetchFn) {
  const qs = new URLSearchParams(params);
  if (auth.key) qs.set("key", auth.key);
  const res = await fetchFn(`${YT}/${path}?${qs}`, {
    headers: auth.token ? { Authorization: `Bearer ${auth.token}` } : {},
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = body?.error?.errors?.[0]?.reason || "";
    const e = new Error(reason === "quotaExceeded" ? "YouTube's daily limit for trends is used up. Try again tomorrow."
      : body?.error?.message || `YouTube said ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return body;
}

/**
 * Trends for { lane, keywords, region }. auth: { key } or { token }.
 * Returns { items, at, cached }.
 */
export async function getTrends({ lane = "", keywords = "", region = "" }, auth, { fetchFn = fetch, now = Date.now(), force = false } = {}) {
  const q = laneQuery(lane, keywords);
  const regionCode = /^[A-Z]{2}$/.test(region) ? region : "US";
  const key = `${q.toLowerCase()}|${regionCode}`;
  const hit = cache.get(key);
  if (!force && hit && now - hit.at < TRENDS_TTL) return { items: hit.items, at: hit.at, cached: true };
  if (!auth?.key && !auth?.token) {
    const e = new Error("Trends aren't set up yet. Connect a YouTube channel, or ask the admin to add a YouTube API key.");
    e.status = 503;
    throw e;
  }
  let videos;
  if (q) {
    const found = await ytGet("search", {
      part: "id", q, type: "video", order: "viewCount", maxResults: "25", regionCode,
      publishedAfter: new Date(now - 7 * 24 * H).toISOString(), safeSearch: "moderate",
    }, auth, fetchFn);
    const ids = (found.items || []).map((i) => i.id?.videoId).filter(Boolean);
    videos = ids.length ? (await ytGet("videos", { part: "snippet,statistics,contentDetails", id: ids.join(",") }, auth, fetchFn)).items : [];
  } else {
    videos = (await ytGet("videos", { part: "snippet,statistics,contentDetails", chart: "mostPopular", regionCode, maxResults: "25" }, auth, fetchFn)).items;
  }
  const items = rankVideos(videos, now);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { at: now, items });
  return { items, at: now, cached: false };
}

export function clearTrendsCache() {
  cache.clear();
}
