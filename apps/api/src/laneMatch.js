// Does a video fit the user's niche? A copy of apps/web/src/laneMatch.js (a test checks they match).
const STOP = new Set(["the", "and", "for", "with", "from", "that", "this", "your", "you", "are", "was", "how", "why", "what", "who", "when", "into", "about", "video", "videos", "clip", "clips", "shorts", "short", "part", "official", "full", "new", "best", "top"]);
const FILE_WORDS = new Set(["img", "vid", "mov", "dsc", "pxl", "mp4", "trim", "rpreplay", "copy", "final"]);
const words = (t) => String(t || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)
  .filter((w) => w.length >= 3 && !/\d/.test(w) && !STOP.has(w) && !FILE_WORDS.has(w));
// "africa" ~ "african", "recap" ~ "recaps": the same first 5 letters, or a whole short word.
const stem = (w) => (w.length > 5 ? w.slice(0, 5) : w.replace(/s$/, ""));

/** true / false, or null when there's nothing to compare (no niche, or no text). */
export function fitsLane(text, lane) {
  const laneWords = words(`${lane?.lane || ""} ${(lane?.keywords || "").replace(/,/g, " ")}`);
  const have = words(text);
  if (!laneWords.length || have.length < 2) return null;
  const stems = new Set(laneWords.map(stem));
  return have.some((w) => stems.has(stem(w)));
}
