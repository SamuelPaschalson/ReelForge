// What a user's posts have in common when they do well. Pure functions: posts in,
// comparisons and recommendations out. Medians (not averages) so one viral post
// doesn't decide everything, and nothing is recommended from fewer than 3 posts.

const CAPTION_NAMES = {
  bold_center: "Bold pop", karaoke: "Karaoke", clean_lower: "Clean lower", boxed: "Boxed",
  bold_yellow: "Bold yellow", neon: "Neon", minimal: "Minimal", impact: "Impact",
};
export const MIN_POSTS = 3;
export const TITLE_ANGLES = ["Curiosity", "Bold claim", "What you get"]; // the Title pack's three kinds
import { fitsLane } from "./laneMatch.js";

export function lengthBucket(s) {
  const d = Number(s) || 0;
  if (d < 20) return "Under 20 s";
  if (d < 35) return "20 to 35 s";
  if (d < 60) return "35 to 60 s";
  if (d < 120) return "1 to 2 min";
  return "Over 2 min";
}

export function titleKind(title) {
  const t = String(title || "").replace(/#\w+/g, "").trim();
  if (!t) return "No title";
  if (/^part\s+\d+/i.test(t)) return "Starts with the part number";
  if (t.includes("?")) return "A question";
  if (/\d/.test(t)) return "Has a number";
  if (/^(you|your|you're|youre)\b/i.test(t)) return "Speaks to the viewer";
  if (t.split(/\s+/).length <= 5) return "Short statement";
  return "Longer statement";
}

export function hourBucket(h) {
  if (h >= 5 && h < 11) return "Morning (5 to 11)";
  if (h >= 11 && h < 16) return "Midday (11 to 16)";
  if (h >= 16 && h < 21) return "Evening (16 to 21)";
  return "Night (21 to 5)";
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** What we know about how a post was made. f = features saved when it was posted. */
export function describe(post, tzOffsetMin = 0, lane = null) {
  const f = post.features || {};
  const dur = Number(f.duration ?? post.duration) || 0;
  const vertical = f.aspect ? /^(9:16|4:5|3:4)$/.test(f.aspect) : true;
  const fits = lane?.lane ? fitsLane(`${post.title || ""}${f.mode === "recap" ? " movie film series recap review" : ""}`, lane) : null;
  const at = new Date((post.scheduleAt || post.postedAt || post.createdAt || 0) - tzOffsetMin * 60_000);
  return {
    format: f.mode === "parts" ? "Parts of a video" : f.mode === "recap" ? "Movie recap" : f.mode === "story" ? "Story video" : "Best clips",
    captions: f.captions === false ? "No captions" : CAPTION_NAMES[f.captionStyle] || "Other",
    opening: f.coldOpen ? "Hook opener" : "Starts as filmed",
    broll: f.broll == null ? null : f.broll === "off" ? "No B-roll" : "With B-roll", // unknown for older posts
    length: lengthBucket(f.duration ?? post.duration),
    shape: dur ? (vertical && dur <= 180 ? "Short" : "Long video") : null,
    angle: TITLE_ANGLES.includes(f.titleAngle) ? f.titleAngle : null, // only titles picked from the Title pack
    niche: fits == null ? null : fits ? "In your niche" : "Off your niche",
    title: titleKind(post.title),
    time: hourBucket(at.getUTCHours()),
    day: DAYS[at.getUTCDay()],
  };
}

export const DIMENSIONS = [
  ["niche", "Your niche"],
  ["format", "What you posted"],
  ["shape", "Short or long"],
  ["angle", "Title angle (from Write with AI)"],
  ["opening", "How it opens"],
  ["title", "Title style"],
  ["length", "Length"],
  ["captions", "Captions"],
  ["broll", "B-roll"],
  ["time", "Time of day"],
  ["day", "Day of the week"],
];

export function median(xs) {
  const a = xs.filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/**
 * posts: [{ id, title, views, avgViewPct?, features, scheduleAt|createdAt, duration }]
 * Returns { n, medianViews, medianWatch, groups: [{ key, label, rows: [{ value, n, views, watch, lift }] }], findings, recommend }
 */
export function analyse(posts, { tzOffsetMin = 0, lane = null } = {}) {
  const usable = posts.filter((p) => Number.isFinite(p.views));
  const base = median(usable.map((p) => p.views)) || 0;
  const watchBase = median(usable.map((p) => p.avgViewPct));
  const described = usable.map((p) => ({ p, d: describe(p, tzOffsetMin, lane) }));
  const groups = DIMENSIONS.map(([key, label]) => {
    const by = new Map();
    for (const { p, d } of described) {
      if (d[key] == null) continue;
      if (!by.has(d[key])) by.set(d[key], []);
      by.get(d[key]).push(p);
    }
    const rows = [...by.entries()].map(([value, ps]) => {
      const views = median(ps.map((x) => x.views));
      return {
        value, n: ps.length, views, watch: median(ps.map((x) => x.avgViewPct)),
        lift: base > 0 && views != null ? Math.round((views / base) * 100) / 100 : null,
      };
    }).sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
    return { key, label, rows };
  });

  // Plain-language findings: a clear winner within a dimension, backed by enough posts.
  const findings = [];
  const recommend = {};
  for (const g of groups) {
    const solid = g.rows.filter((r) => r.n >= MIN_POSTS && r.views != null);
    if (solid.length < 2) continue;
    const [best, ...rest] = solid;
    const runner = rest[0];
    if (!runner || !best.views || best.views < runner.views * 1.3) continue;
    const times = runner.views > 0 ? Math.round((best.views / runner.views) * 10) / 10 : null;
    findings.push({
      key: g.key, value: best.value, n: best.n,
      text: `${g.label}: "${best.value}" gets ${times ? `${times}x` : "more"} the views of "${runner.value}" (median ${Math.round(best.views)} vs ${Math.round(runner.views)}, ${best.n} posts).`,
    });
    recommend[g.key] = best.value;
  }
  return { n: usable.length, medianViews: base, medianWatch: watchBase, groups, findings, recommend };
}

/** Settings that follow from the findings, for New project and autopilot. */
export function settingsFrom(recommend) {
  const out = {};
  if (recommend.opening) out.coldOpen = recommend.opening === "Hook opener";
  const cap = Object.entries(CAPTION_NAMES).find(([, name]) => name === recommend.captions);
  if (cap) out.captionStyle = cap[0];
  if (recommend.broll) out.broll = recommend.broll === "With B-roll" ? "light" : "off";
  const hours = { "Morning (5 to 11)": 8, "Midday (11 to 16)": 13, "Evening (16 to 21)": 18, "Night (21 to 5)": 21 };
  if (hours[recommend.time] != null) out.postHour = hours[recommend.time];
  const len = { "Under 20 s": [12, 20], "20 to 35 s": [20, 35], "35 to 60 s": [35, 60], "1 to 2 min": [60, 120] };
  if (len[recommend.length]) [out.minLen, out.maxLen] = len[recommend.length];
  return out;
}
