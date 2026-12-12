// A ready-to-edit post for a clip: title, caption, hashtags and YouTube tags.
// Uses the AI's suggestions when the clip has them; otherwise drafts them from
// the clip's own transcript and the source video's title, so the publish form
// is never empty.

const STOP = new Set(`a an and are as at be been but by can could did do does dont doesnt for from get got had has have
he her here him his how i if im in into is it its ive just know let like me more my no not now of off on one or our out
over really right said say says she so some than that thats the their them then there these they this those to too up us
very was way we well were what whats when where which who why will with would yeah yes you your youre going gonna want
wanna thing things people kind sort lot also back about because okay alright actually basically something anything
everything nothing time make made see look come came went said tell told think mean happening going saying
talking doing getting being having finish start started still even much many first last next every
never always little great good bad sure maybe please thank thanks
official teaser video full exclusive reveal clip clips version remastered lyrics audio hd uhd shorts short episode
watch new latest part trailer`.split(/\s+/));

const words = (s) => (String(s || "").toLowerCase().match(/[a-z][a-z'’-]{2,}/g) || [])
  .map((w) => w.replace(/['’]/g, ""));

function sentences(text) {
  const all = String(text || "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  // A clip can begin on the tail of a sentence ("come back. Let's..."): drop that fragment.
  if (all.length > 1 && /^[a-z]/.test(all[0])) all.shift();
  return all;
}

const LEAD = /^(and|but|so|then|also|because|or|well|okay|ok|yeah|um|uh)[,\s]+/i;

// Cut at a word boundary without leaving a dangling "and"/"the".
function clip(text, max) {
  const t = String(text || "").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1).replace(/\s+\S*$/, "").replace(/[\s,;:–-]+(and|or|but|the|a|to|of|so)?$/i, "");
  return `${cut}…`;
}

const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The most telling words of the clip (frequent, not filler). Words from the
// video's title count extra: they name the topic.
export function keywords(text, n = 5, topic = "") {
  const counts = new Map();
  const add = (w, by) => {
    if (STOP.has(w) || w.length < 4 || /ing$/.test(w) && w.length < 8) return;
    counts.set(w, (counts.get(w) || 0) + by);
  };
  for (const w of words(text)) add(w, 1);
  for (const w of new Set(words(topic))) add(w, 2);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, n)
    .map(([w]) => w);
}

// A hook-like title: a question from the clip if there is one, else its
// strongest opening sentence.
export function draftTitle(transcript) {
  const s = sentences(transcript).map((x) => x.replace(LEAD, "")).filter((x) => x.split(" ").length >= 4);
  if (!s.length) return "";
  const q = s.find((x) => x.endsWith("?") && x.length <= 90);
  // otherwise the most quotable short line: complete, not too long
  const line = q || s.find((x) => /[.!]$/.test(x) && x.length <= 80) || s[0];
  return clip(capitalise(line.replace(/[.]$/, "")), 90);
}

export function draftPost(clipData = {}, { sourceTitle = "", aspect } = {}) {
  const transcript = clipData.transcript || "";
  const keys = keywords(transcript, 6, sourceTitle);
  const title = clipData.title || draftTitle(transcript);
  let description = clipData.description || "";
  if (!description) {
    const s = sentences(transcript);
    const body = s.slice(0, 2).join(" ");
    description = [clip(body, 220), sourceTitle ? `From: ${clip(sourceTitle, 100)}` : ""].filter(Boolean).join("\n\n");
  }
  const vertical = !aspect || ["9:16", "4:5", "1:1"].includes(aspect);
  const hashtags = clipData.hashtags?.length
    ? clipData.hashtags
    : [...keys.slice(0, 4).map((k) => `#${k.replace(/[^a-z0-9]/g, "")}`), ...(vertical ? ["#shorts"] : [])];
  const tags = [...new Set([...(clipData.hashtags || []).map((h) => h.replace(/^#/, "")), ...keys])].slice(0, 12);
  return { title, description, hashtags, tags, fromAi: !!(clipData.title || clipData.description) };
}
