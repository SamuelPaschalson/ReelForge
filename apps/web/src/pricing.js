// What a project costs, line by line. Mirrors creditBreakdown in apps/api/src/credits.js
// (an API test checks the two agree); P is PRICING as /api/health sends it.
export function creditBreakdown(P, { durationSec = 0, options = {} } = {}) {
  const mins = Math.max(1, Math.ceil((Number(durationSec) || 0) / 60));
  const items = [];
  let total = 0;
  const add = (label, credits) => { items.push({ label, credits }); total += credits; };
  if (options.mode === "story") {
    const st = options.story || {};
    const secs = st.script ? Math.max(15, String(st.script).trim().split(/\s+/).length / 2.5) : (Number(st.minutes) || 1) * 60;
    add("Story video (script, voice, footage)", Math.max(P.story.min, Math.ceil((secs / 60) * P.story.perMinute)));
  } else if (options.mode === "recap" && options.recapDub) {
    add("Recap in another language", P.dub);
  } else if (options.mode === "recap") {
    const extra = Math.max(0, Math.ceil((mins - P.recap.includedMinutes) / P.recap.extraMinutes));
    add(`Recap (film up to ${P.recap.includedMinutes} min)`, P.recap.start);
    if (extra) add(`Longer film (+${extra * P.recap.extraMinutes} min)`, extra * P.recap.perExtra);
    if (options.recapStrength === "commentary") add("Commentary: stock footage", P.commentary);
  } else {
    add("Starting price", P.clips.start);
    add(`Video processing (${mins} min)`, mins * P.clips.perMinute);
    const n = Number(options.n) || 0;
    if (options.mode !== "parts" && n > P.includedClips) add(`${n - P.includedClips} extra clip${n - P.includedClips === 1 ? "" : "s"}`, (n - P.includedClips) * P.perExtraClip);
  }
  if (options.broll === "more" && options.mode !== "recap") add("B-roll: More", P.brollMore);
  if (options.captionLang) add("Caption translation", P.translation);
  items.push({ label: "Captions and music", credits: 0, free: true });
  return { items, total, minutes: mins };
}
