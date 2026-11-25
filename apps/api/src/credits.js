// Credit metering: what a video costs to process, and the ledger that records
// each spend. Pricing mirrors the OpusClip model (tool3.txt): processing is
// charged per minute of source; clipping and captions are free; translation is
// a premium add-on. Tunable here in one place; the UI reads PRICING from
// /api/workspace so the Summary always matches what the server will charge.
import fs from "node:fs";
import path from "node:path";

import { PROJECTS_DIR } from "./paths.js";
import { q, qOne } from "./db.js";

export const PRICING = {
  perMinute: 1, // credits per started minute of source video (processing)
  minPerVideo: 1, // never free, even for a very short clip
  translation: 5, // burned-in caption translation into another language (LLM)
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
export function creditBreakdown({ durationSec = 0, options = {} } = {}) {
  const mins = Math.max(PRICING.minPerVideo, Math.ceil((Number(durationSec) || 0) / 60));
  const processing = mins * PRICING.perMinute;
  const items = [
    { label: "Video processing", credits: processing },
    { label: "Clipping", credits: 0, free: true },
    { label: "Captions", credits: 0, free: true },
  ];
  let total = processing;
  if (options.captionLang) {
    items.push({ label: "Caption translation", credits: PRICING.translation });
    total += PRICING.translation;
  }
  return { items, total, minutes: mins };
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
