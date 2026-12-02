// Partner referrals: creators, promoters and collaborators share
// rindrow.com/?ref=CODE. We record every step a referred person takes (visit,
// waitlist, sign-up, paid upgrade, renewal, cancellation) with amounts, so
// rewards can be decided and paid later from exact records.
//
// Rules:
//   * Last click wins within 60 days (the rf_ref cookie is refreshed on each
//     partner link visit). An account keeps the partner it signed up with.
//   * Partners can't refer themselves (same email).
//   * Paused partners stop collecting new referrals.
//   * Payments are counted once (unique Stripe event id).
import crypto from "node:crypto";
import { config } from "./config.js";
import { dbEnabled, q, qOne } from "./db.js";
import { getSetting } from "./settings.js";

export const REF_COOKIE = "rf_ref";
const WINDOW_MS = 60 * 24 * 3600_000;
export const CODE_RE = /^[A-Za-z0-9_-]{3,40}$/;
export const KINDS = ["creator", "promoter", "collaborator", "affiliate"]; // "friend" = a user's personal invite link

export class ReferralError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function initReferralTables() {
  await q(`
    CREATE TABLE IF NOT EXISTS partners (
      id          VARCHAR(32)  NOT NULL PRIMARY KEY,
      code        VARCHAR(40)  NOT NULL,
      name        VARCHAR(120) NOT NULL,
      email       VARCHAR(255) NULL,
      kind        VARCHAR(20)  NOT NULL DEFAULT 'creator',
      status      ENUM('active','paused') NOT NULL DEFAULT 'active',
      notes       TEXT         NULL,
      created_at  BIGINT       NOT NULL,
      updated_at  BIGINT       NOT NULL,
      UNIQUE KEY uq_code (code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS referral_events (
      id            BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
      partner_code  VARCHAR(40)  NOT NULL,
      kind          VARCHAR(16)  NOT NULL,
      user_id       VARCHAR(32)  NULL,
      email         VARCHAR(255) NULL,
      plan          VARCHAR(16)  NULL,
      amount_cents  INT          NULL,
      currency      VARCHAR(8)   NULL,
      source_id     VARCHAR(80)  NULL,
      created_at    BIGINT       NOT NULL,
      INDEX idx_partner (partner_code, kind),
      INDEX idx_user (user_id),
      UNIQUE KEY uq_source (source_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  const has = async (table, col) => Number((await qOne(`SELECT COUNT(*) n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, col]))?.n);
  for (const [col, ddl] of [["referred_by", "ADD COLUMN referred_by VARCHAR(40) NULL"], ["referred_at", "ADD COLUMN referred_at BIGINT NULL"]]) {
    if (!(await has("users", col))) await q(`ALTER TABLE users ${ddl}`);
  }
  // Personal invite links: a "friend" partner row owned by a user.
  if (!(await has("partners", "owner_user_id"))) await q(`ALTER TABLE partners ADD COLUMN owner_user_id VARCHAR(32) NULL, ADD UNIQUE KEY uq_owner (owner_user_id)`);
}

const secure = () => config.webBaseUrl.startsWith("https://") || config.publicBaseUrl.startsWith("https://");
function refCookie(code) {
  const parts = [`${REF_COOKIE}=${encodeURIComponent(code)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${Math.floor(WINDOW_MS / 1000)}`];
  if (secure()) parts.push("Secure");
  return parts.join("; ");
}

export const cleanCode = (c) => {
  const s = String(c || "").trim();
  return CODE_RE.test(s) ? s : null;
};

export async function activePartner(code) {
  const c = cleanCode(code);
  if (!c || !dbEnabled()) return null;
  const p = await qOne(`SELECT * FROM partners WHERE code = ? AND status = 'active'`, [c]);
  if (p?.kind === "friend" && !inviteSettings().on) return null; // invites switched off in Admin
  return p;
}

// ---------------------------------------------------------------- invite friends
// Every user can share a personal link. Rewards are RinDrow credits, set in
// Admin: a welcome bonus for the friend, and a reward for the inviter when the
// friend becomes a paying user (sign-up rewards default to 0: easy to farm).
const intSetting = (name, dflt) => {
  const n = parseInt(getSetting(name), 10);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
};
export function inviteSettings() {
  return {
    on: (getSetting("INVITES") || "on").toLowerCase() === "on",
    welcome: intSetting("INVITE_WELCOME", 50),
    rewardSignup: intSetting("INVITE_REWARD_SIGNUP", 0),
    rewardPaid: intSetting("INVITE_REWARD_PAID", 100),
    monthlyCap: intSetting("INVITE_MONTHLY_CAP", 20),
  };
}

async function grantCredits(userId, amount, reason, ref) {
  if (!amount) return 0;
  const r = await q(`UPDATE users SET credits = LEAST(10000000, credits + ?), updated_at = ? WHERE id = ? AND status = 'active'`, [amount, Date.now(), userId]);
  if (!r.affectedRows) return 0;
  const row = await qOne(`SELECT credits FROM users WHERE id = ?`, [userId]);
  await q(`INSERT INTO credit_transactions (user_id, project_id, amount, reason, balance_after, created_at) VALUES (?,?,?,?,?,?)`,
    [userId, ref || null, amount, reason, Number(row?.credits ?? 0), Date.now()]);
  return amount;
}

// The inviter's reward, at most `monthlyCap` rewarded friends per 30 days.
async function rewardInviter(p, friendId, amount, sourceId) {
  if (!amount || !p.owner_user_id) return;
  const s = inviteSettings();
  const recent = await qOne(`SELECT COUNT(*) n FROM credit_transactions WHERE user_id = ? AND reason = 'invite_reward' AND created_at > ?`, [p.owner_user_id, Date.now() - 30 * 24 * 3600_000]);
  if (Number(recent?.n) >= s.monthlyCap) return;
  if (!(await record(p.code, "reward", { userId: friendId, amountCents: null, sourceId }))) return; // once per friend and event
  await grantCredits(p.owner_user_id, amount, "invite_reward", friendId);
}

function newInviteCode(name) {
  const base = String(name || "").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 5);
  const rand = crypto.randomBytes(4).toString("base64url").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 4);
  return `${base || "RD"}${rand}`.slice(0, 12).padEnd(4, "X");
}

// The signed-in user's link and results (the link is created on first visit).
export async function myInvite(user) {
  const s = inviteSettings();
  if (!s.on || !dbEnabled()) return { on: false };
  let p = await qOne(`SELECT * FROM partners WHERE owner_user_id = ?`, [user.id]);
  if (!p) {
    for (let i = 0; i < 5 && !p; i += 1) {
      const code = newInviteCode(user.name || user.email);
      if (await qOne(`SELECT id FROM partners WHERE code = ?`, [code])) continue;
      const now = Date.now();
      await q(`INSERT INTO partners (id, code, name, email, kind, status, notes, owner_user_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [`pt_${crypto.randomBytes(8).toString("hex")}`, code, String(user.name || user.email).slice(0, 120), user.email, "friend", "active", null, user.id, now, now]);
      p = await qOne(`SELECT * FROM partners WHERE owner_user_id = ?`, [user.id]);
    }
  }
  if (!p) throw new ReferralError(500, "Couldn't create your invite link. Try again.");
  const stats = await q(`SELECT kind, COUNT(DISTINCT user_id) n FROM referral_events WHERE partner_code = ? AND kind IN ('signup','paid') GROUP BY kind`, [p.code]);
  const earned = await qOne(`SELECT COALESCE(SUM(amount), 0) c FROM credit_transactions WHERE user_id = ? AND reason = 'invite_reward'`, [user.id]);
  return {
    on: true, code: p.code, link: `${config.webBaseUrl.replace(/\/$/, "")}/?ref=${p.code}`,
    joined: Number(stats.find((x) => x.kind === "signup")?.n || 0),
    paid: Number(stats.find((x) => x.kind === "paid")?.n || 0),
    earned: Number(earned?.c || 0),
    welcome: s.welcome, rewardSignup: s.rewardSignup, rewardPaid: s.rewardPaid, monthlyCap: s.monthlyCap,
  };
}

async function record(partnerCode, kind, extra = {}) {
  const r = await q(`INSERT IGNORE INTO referral_events (partner_code, kind, user_id, email, plan, amount_cents, currency, source_id, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`,
  [partnerCode, kind, extra.userId || null, extra.email || null, extra.plan || null,
    Number.isFinite(extra.amountCents) ? extra.amountCents : null, extra.currency || null, extra.sourceId || null, Date.now()]);
  return r?.affectedRows || 0;
}

// A visit with ?ref=CODE: remember the partner (cookie) and count the visit
// once per visitor per day.
const seenVisits = new Map();
export async function trackVisit(req, res, code) {
  const p = await activePartner(code);
  if (!p) return false;
  res.append("Set-Cookie", refCookie(p.code));
  const key = `${p.code}:${req.ip}:${new Date().toISOString().slice(0, 10)}`;
  if (!seenVisits.has(key)) {
    seenVisits.set(key, 1);
    if (seenVisits.size > 50_000) seenVisits.clear();
    await record(p.code, "visit");
  }
  return true;
}

function cookieCode(req) {
  const m = String(req.headers.cookie || "").match(/(?:^|;\s*)rf_ref=([^;]+)/);
  return m ? cleanCode(decodeURIComponent(m[1])) : null;
}

// Waitlist join: from the cookie, or a `link_CODE` source on the shared page.
export async function trackWaitlist(req, email, source) {
  if (!dbEnabled()) return;
  const fromSource = String(source || "").startsWith("link_") ? String(source).slice(5) : null;
  const p = (await activePartner(cookieCode(req))) || (await activePartner(fromSource));
  if (!p || (p.email && p.email.toLowerCase() === email)) return;
  await record(p.code, "waitlist", { email, sourceId: `waitlist:${p.code}:${email}` });
}

// New account: attribute to the partner from the cookie, else from the
// waitlist entry they joined through a partner link.
export async function trackSignup(req, user) {
  if (!dbEnabled() || !user?.id) return;
  let p = await activePartner(cookieCode(req));
  if (!p) {
    const w = await qOne(`SELECT source FROM waitlist WHERE email = ?`, [user.email]);
    if (w?.source?.startsWith("link_")) p = await activePartner(w.source.slice(5));
  }
  if (!p || (p.email && p.email.toLowerCase() === String(user.email).toLowerCase())) return;
  const set = await q(`UPDATE users SET referred_by = ?, referred_at = ? WHERE id = ? AND referred_by IS NULL`, [p.code, Date.now(), user.id]);
  if (!set.affectedRows) return;
  await record(p.code, "signup", { userId: user.id, email: user.email, plan: user.plan, sourceId: `signup:${user.id}` });
  if (p.kind === "friend") {
    const s = inviteSettings();
    await grantCredits(user.id, s.welcome, "invite_welcome", p.code);
    await rewardInviter(p, user.id, s.rewardSignup, `invite_signup:${user.id}`);
  }
}

// Money events from the Stripe webhook (each Stripe event id counted once).
export async function trackPayment({ userId, customerId, kind, plan, amountCents, currency, eventId }) {
  if (!dbEnabled()) return;
  const u = userId
    ? await qOne(`SELECT id, email, referred_by FROM users WHERE id = ?`, [userId])
    : customerId ? await qOne(`SELECT id, email, referred_by FROM users WHERE stripe_customer_id = ?`, [customerId]) : null;
  if (!u?.referred_by) return;
  await record(u.referred_by, kind, { userId: u.id, email: u.email, plan, amountCents, currency, sourceId: `stripe:${eventId}` });
  if (kind === "paid") {
    const p = await activePartner(u.referred_by);
    if (p?.kind === "friend") await rewardInviter(p, u.id, inviteSettings().rewardPaid, `invite_paid:${u.id}`);
  }
}

// ---------------------------------------------------------------- admin
export async function listPartners() {
  const partners = await q(`SELECT * FROM partners WHERE kind <> 'friend' ORDER BY created_at DESC`);
  const stats = await q(`SELECT partner_code, kind, COUNT(*) n, COUNT(DISTINCT user_id) users, COALESCE(SUM(amount_cents), 0) cents, MAX(created_at) last_at
    FROM referral_events GROUP BY partner_code, kind`);
  const by = {};
  for (const s of stats) {
    const b = (by[s.partner_code] ||= { visits: 0, waitlist: 0, signups: 0, paidUsers: 0, payments: 0, revenueCents: 0, churned: 0, lastAt: 0 });
    if (s.kind === "visit") b.visits = Number(s.n);
    if (s.kind === "waitlist") b.waitlist = Number(s.n);
    if (s.kind === "signup") b.signups = Number(s.n);
    if (s.kind === "paid") b.paidUsers = Number(s.users);
    if (s.kind === "paid" || s.kind === "renewal") { b.payments += Number(s.n); b.revenueCents += Number(s.cents); }
    if (s.kind === "churn") b.churned = Number(s.users);
    b.lastAt = Math.max(b.lastAt, Number(s.last_at));
  }
  return partners.map((p) => ({
    id: p.id, code: p.code, name: p.name, email: p.email, kind: p.kind, status: p.status, notes: p.notes || "",
    createdAt: Number(p.created_at), stats: by[p.code] || { visits: 0, waitlist: 0, signups: 0, paidUsers: 0, payments: 0, revenueCents: 0, churned: 0, lastAt: 0 },
  }));
}

function validate(body, partial = false) {
  const out = {};
  if (!partial || body.name !== undefined) {
    const name = String(body.name || "").trim().slice(0, 120);
    if (!name) throw new ReferralError(400, "Give the partner a name.");
    out.name = name;
  }
  if (body.email !== undefined) {
    const email = String(body.email || "").trim().toLowerCase();
    if (email && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/.test(email)) throw new ReferralError(400, "Enter a valid email, or leave it empty.");
    out.email = email || null;
  }
  if (body.kind !== undefined) {
    if (!KINDS.includes(body.kind)) throw new ReferralError(400, "Unknown partner type.");
    out.kind = body.kind;
  }
  if (body.status !== undefined) {
    if (!["active", "paused"].includes(body.status)) throw new ReferralError(400, "Unknown status.");
    out.status = body.status;
  }
  if (body.notes !== undefined) out.notes = String(body.notes || "").slice(0, 4000);
  return out;
}

export async function createPartner(body = {}) {
  const v = validate(body);
  const code = cleanCode(body.code || v.name.replace(/[^A-Za-z0-9]+/g, "").toUpperCase().slice(0, 16));
  if (!code) throw new ReferralError(400, "Codes are 3 to 40 letters, numbers, - or _.");
  if (await qOne(`SELECT id FROM partners WHERE code = ?`, [code])) throw new ReferralError(409, "That code is already taken.");
  const now = Date.now();
  const id = `pt_${crypto.randomBytes(8).toString("hex")}`;
  await q(`INSERT INTO partners (id, code, name, email, kind, status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    [id, code, v.name, v.email ?? null, v.kind || "creator", "active", v.notes ?? null, now, now]);
  return id;
}

export async function updatePartner(id, body = {}) {
  const v = validate(body, true);
  const keys = Object.keys(v);
  if (!keys.length) throw new ReferralError(400, "Nothing to change.");
  const r = await q(`UPDATE partners SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, [...keys.map((k) => v[k]), Date.now(), id]);
  if (!r.affectedRows) throw new ReferralError(404, "Partner not found.");
}

export async function partnerEvents(id) {
  const p = await qOne(`SELECT code FROM partners WHERE id = ?`, [id]);
  if (!p) throw new ReferralError(404, "Partner not found.");
  const rows = await q(`SELECT e.kind, e.user_id, e.email, e.plan, e.amount_cents, e.currency, e.created_at, u.plan current_plan
    FROM referral_events e LEFT JOIN users u ON u.id = e.user_id
    WHERE e.partner_code = ? AND e.kind <> 'visit' ORDER BY e.created_at DESC LIMIT 500`, [p.code]);
  return rows.map((r) => ({
    kind: r.kind, userId: r.user_id, email: r.email, plan: r.plan, currentPlan: r.current_plan || null,
    amountCents: r.amount_cents == null ? null : Number(r.amount_cents), currency: r.currency, at: Number(r.created_at),
  }));
}

const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export async function referralsCsv() {
  const rows = await q(`SELECT e.partner_code, p.name partner_name, e.kind, e.email, e.user_id, e.plan, e.amount_cents, e.currency, e.created_at
    FROM referral_events e LEFT JOIN partners p ON p.code = e.partner_code WHERE e.kind <> 'visit' ORDER BY e.created_at`);
  const head = ["partner_code", "partner_name", "event", "email", "user_id", "plan", "amount", "currency", "date"];
  return [head.join(","), ...rows.map((r) => [r.partner_code, r.partner_name, r.kind, r.email, r.user_id, r.plan,
    r.amount_cents == null ? "" : (Number(r.amount_cents) / 100).toFixed(2), r.currency, new Date(Number(r.created_at)).toISOString()].map(csvCell).join(","))].join("\n");
}
