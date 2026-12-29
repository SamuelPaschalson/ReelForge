// Credit metering: what a video costs to process, and the ledger that records
// each spend. Each kind of video has a starting price sized to the work it takes
// (clips 3 + 1 a minute, story 5 a minute, recap 40); captions and music are free.
// Tunable here in one place; the UI reads PRICING from /api/health and runs the
// same sums (apps/web/src/pricing.js) so the Summary matches what is charged.
import fs from "node:fs";
import path from "node:path";

import { PROJECTS_DIR } from "./paths.js";
import { q, qOne } from "./db.js";

export const PRICING = {
  clips: { start: 3, perMinute: 1 }, // clips and parts: 3 to start + 1 per started minute of source
  story: { perMinute: 5, min: 5 }, // story video: 5 per minute of output
  recap: { start: 40, includedMinutes: 60, perExtra: 10, extraMinutes: 30 }, // a film up to 1 h, then 10 per extra 30 min
  commentary: 10, // Commentary recap: stock footage on top of the recap price
  dub: 10, // a recap re-voiced in another language
  includedClips: 10, perExtraClip: 1, // more than 10 clips: 1 per extra clip
  brollMore: 3, // B-roll "More"
  translation: 5, // burned-in caption translation into another language (LLM)
  studioRender: 3, // Recap Studio: re-render after edits
};

// Source duration (seconds) from a finished project's manifest.
export function sourceSecondsOf(projectId) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, projectId, "manifest.json"), "utf-8"));
    return Number(m.source?.duration) || 0;
  } catch {
    return 0;
  }
}

// Line-item breakdown for the Summary panel and the amount to charge. durationSec
// may be a client estimate (before processing) or the real value (at charge time).
// Keep in step with apps/web/src/pricing.js (a test checks they agree).
export function creditBreakdown({ durationSec = 0, options = {} } = {}) {
  const P = PRICING;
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

// Credits a user has spent in the last `windowMs` (default 24 h): the sum of the
// negative rows in the ledger. The daily cap (spending safety, GENERATION.md §7)
// uses this to stop a bug or a runaway autopilot from draining an account in a day.
export async function dailySpent(userId, windowMs = 24 * 60 * 60 * 1000) {
  if (!userId) return 0;
  const since = Date.now() - windowMs;
  const row = await qOne(
    `SELECT COALESCE(SUM(-amount), 0) AS spent FROM credit_transactions WHERE user_id = ? AND amount < 0 AND created_at >= ?`,
    [userId, since],
  );
  return Number(row?.spent) || 0;
}

// A flat charge (Recap Studio re-render). Same ledger; balance floors at 0.
export async function chargeFlat({ userId, projectId, amount, reason }) {
  if (!userId || !(amount > 0)) return null;
  const user = await qOne(`SELECT credits FROM users WHERE id = ?`, [userId]);
  if (!user) return null;
  const balanceAfter = Math.max(0, Number(user.credits) - amount);
  const now = Date.now();
  await q(`UPDATE users SET credits = ?, updated_at = ? WHERE id = ?`, [balanceAfter, now, userId]);
  await q(
    `INSERT INTO credit_transactions (user_id, project_id, amount, reason, balance_after, created_at)
     VALUES (?,?,?,?,?,?)`,
    [userId, projectId, -amount, reason, balanceAfter, now],
  );
  return { charged: amount, balance: balanceAfter };
}

// Charge a user for a finished project. Idempotent per project: the caller sets
// a `creditsCharged` flag so retries/make-more never double-charge. Guests and
// deleted users (no row) are never charged. Balance floors at 0.
export async function chargeForProject({ userId, projectId, options }) {
  if (!userId) return null;
  const user = await qOne(`SELECT credits FROM users WHERE id = ?`, [userId]);
  if (!user) return null;
  const durationSec = sourceSecondsOf(projectId);
  const { total } = creditBreakdown({ durationSec, options });
  if (total <= 0) return null;
  const balanceAfter = Math.max(0, Number(user.credits) - total);
  const now = Date.now();
  await q(`UPDATE users SET credits = ?, updated_at = ? WHERE id = ?`, [balanceAfter, now, userId]);
  await q(
    `INSERT INTO credit_transactions (user_id, project_id, amount, reason, balance_after, created_at)
     VALUES (?,?,?,?,?,?)`,
    [userId, projectId, -total, "processing", balanceAfter, now],
  );
  return { charged: total, balance: balanceAfter };
}
