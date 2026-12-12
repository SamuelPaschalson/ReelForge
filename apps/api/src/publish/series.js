// Series calendar: one post per part, spaced out, each pointing to the next.
// Pure (no I/O) so it can be tested and previewed before anything is scheduled.

export const CADENCES = { 12: "Twice a day", 24: "Every day", 48: "Every 2 days", 168: "Every week" };
export const MAX_PARTS = 60;

const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const hookOf = (c) => {
  const t = clean(c.title, 100);
  return t && !/^part\s+\d+(\s+of\s+\d+)?$/i.test(t) ? t : "";
};
const partNo = (c, i) => {
  if (Number(c.partIndex) > 0) return Number(c.partIndex);
  const m = /part\s+(\d+)/i.exec(c.title || "");
  return m ? Number(m[1]) : Number(/clip_(\d+)/.exec(c.id || "")?.[1]) || i + 1;
};

function when(t, tz) {
  try {
    return new Date(t).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz || undefined });
  } catch {
    return new Date(t).toUTCString();
  }
}

/**
 * clips: the parts in order. start: ms timestamp of Part 1. everyHours: gap between parts.
 * Returns [{ clipId, part, total, scheduleAt, title, description, hashtags }].
 */
export function planSeries({ clips, start, everyHours = 24, baseTitle = "", description = "", hashtags = [], timeZone } = {}) {
  if (!Array.isArray(clips) || !clips.length) throw new Error("This project has no parts to schedule.");
  if (clips.length > MAX_PARTS) throw new Error(`A series can have up to ${MAX_PARTS} parts.`);
  const gap = Number(everyHours);
  if (!CADENCES[gap]) throw new Error("Pick how often a part goes out.");
  const t0 = Number(start);
  if (!Number.isFinite(t0) || t0 < Date.now() - 5 * 60_000) throw new Error("Pick a start time in the future.");
  if (t0 > Date.now() + 180 * 86400_000) throw new Error("Pick a start within the next six months.");
  const ordered = clips.map((c, i) => ({ c, n: partNo(c, i) })).sort((a, b) => a.n - b.n);
  const total = ordered.length;
  const base = clean(baseTitle, 80);
  const extra = clean(description, 1200);
  const tags = (hashtags || []).map((h) => clean(h, 40).replace(/^#?/, "#")).filter((h) => h.length > 1).slice(0, 10);
  return ordered.map(({ c }, i) => {
    const part = i + 1;
    const scheduleAt = t0 + i * gap * 3600_000;
    const label = `Part ${part} of ${total}`;
    const next = part < total
      ? `Part ${part + 1} is out ${when(scheduleAt + gap * 3600_000, timeZone)}. Follow so you don't miss it.`
      : "That's the final part. Thanks for watching the whole series!";
    const prev = part > 1 ? `Missed the start? Part 1 is on the channel.` : "";
    return {
      clipId: c.id,
      part,
      total,
      scheduleAt,
      // Hook first: the feed shows the title to people who never saw Part 1. The part
      // number goes last; the series title only when the part has no hook of its own.
      title: (hookOf(c) ? `${hookOf(c).slice(0, 80)} (Part ${part}/${total})` : base ? `${base} | ${label}` : label).slice(0, 100),
      description: [extra, `${label}. ${next}`, prev].filter(Boolean).join("\n\n").slice(0, 2000),
      hashtags: tags,
    };
  });
}
