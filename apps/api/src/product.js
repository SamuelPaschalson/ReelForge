// Product features: Brand Kits (caption designer), Analytics, Billing.
import crypto from "node:crypto";
import { trackPayment } from "./referrals.js";
import express from "express";
import fs from "node:fs";
import path from "node:path";

import { config, CAPTION_STYLES } from "./config.js";
import { q, qOne } from "./db.js";
import { PLANS, requireUser, userView } from "./auth.js";
import { getSetting } from "./settings.js";
import { PROJECTS_DIR } from "./paths.js";

export class ProductError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ============================================================== brand kits
export const SAFE_FONTS = ["Arial", "Arial Black", "Impact", "Verdana", "Georgia", "Trebuchet MS", "Tahoma", "Segoe UI"];
const HEX = /^#[0-9a-fA-F]{6}$/;
const MAX_KITS = 20;

// Whitelist + validate a kit. Unknown keys are dropped; bad values rejected.
export function sanitizeKit(input = {}) {
  const k = input && typeof input === "object" ? input : {};
  const out = {};
  const color = (key) => {
    if (k[key] === undefined || k[key] === null || k[key] === "") return;
    if (String(k[key]).toLowerCase() === "none") { out[key] = "none"; return; } // transparent swatch
    if (!HEX.test(String(k[key]))) throw new ProductError(400, `${key} must be a colour like #FF2D7A, or none.`);
    out[key] = String(k[key]).toUpperCase();
  };
  if (k.preset !== undefined) {
    if (!CAPTION_STYLES.has(k.preset)) throw new ProductError(400, "Unknown caption preset.");
    out.preset = k.preset;
  }
  if (k.font !== undefined) {
    if (!SAFE_FONTS.includes(k.font)) throw new ProductError(400, "Unsupported font.");
    out.font = k.font;
  }
  if (k.size !== undefined) {
    if (!["s", "m", "l", "xl"].includes(k.size)) throw new ProductError(400, "Size must be s, m, l or xl.");
    out.size = k.size;
  }
  if (k.position !== undefined) {
    if (!["top", "middle", "bottom"].includes(k.position)) throw new ProductError(400, "Position must be top, middle or bottom.");
    out.position = k.position;
  }
  if (k.animation !== undefined) {
    if (!["pop", "bounce", "flip", "fade", "karaoke", "typewriter", "none"].includes(k.animation)) throw new ProductError(400, "Unknown animation.");
    out.animation = k.animation;
  }
  for (const b of ["uppercase", "boxed", "progressBar", "hookTitle"]) {
    if (k[b] !== undefined) out[b] = !!k[b];
  }
  for (const c of ["textColor", "outlineColor", "highlightColor", "boxColor", "progressColor"]) color(c);
  if (k.watermark !== undefined && k.watermark !== null) {
    out.watermark = String(k.watermark).trim().slice(0, 40) || undefined;
  }
  // Watermark (same options as a project: none | reelforge | text | logo).
  if (k.watermarkMode !== undefined) {
    if (!["none", "reelforge", "text", "logo"].includes(k.watermarkMode)) throw new ProductError(400, "Unknown watermark type.");
    out.watermarkMode = k.watermarkMode;
  }
  if (k.watermarkLogo !== undefined && k.watermarkLogo !== null) {
    if (!/^[A-Za-z0-9_-]{10,40}\.(png|jpg|webp)$/.test(String(k.watermarkLogo))) throw new ProductError(400, "Upload the logo again.");
    out.watermarkLogo = String(k.watermarkLogo);
  }
  if (k.watermarkPosition !== undefined) {
    if (!["smart", "tl", "tr", "bl", "br"].includes(k.watermarkPosition)) throw new ProductError(400, "Unknown watermark position.");
    out.watermarkPosition = k.watermarkPosition;
  }
  if (k.watermarkMotion !== undefined) out.watermarkMotion = ["hop", "roam"].includes(k.watermarkMotion) ? k.watermarkMotion : "static";
  if (k.watermarkEvery !== undefined) out.watermarkEvery = Math.round(Math.min(60, Math.max(2, Number(k.watermarkEvery) || 6)));
  if (k.watermarkOpacity !== undefined) out.watermarkOpacity = Math.round(Math.min(1, Math.max(0.1, Number(k.watermarkOpacity) || 0.8)) * 100) / 100;
  if (k.overlays !== undefined && k.overlays !== null) out.overlays = sanitizeOverlays(k.overlays);
  if (out.watermarkMode === "text" && !out.watermark) out.watermarkMode = "none";
  if (out.watermarkMode === "logo" && !out.watermarkLogo) out.watermarkMode = "none";
  return out;
}

// Brand overlays (Pro): now-playing card, up to 3 stickers, an outro card.
// Assets are referenced by id (uploaded via /api/brand/assets), never by path.
export const ASSET_ID_RE = /^[A-Za-z0-9_-]{10,40}\.(png|jpg|webp|gif)$/;
const SPOTS = ["tl", "tc", "tr", "ml", "c", "mr", "bl", "bc", "br"];
function sanitizeOverlays(o) {
  if (typeof o !== "object") throw new ProductError(400, "Overlays must be an object.");
  const txt = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f{}\\]/g, "").trim().slice(0, n) : "");
  const hex = (v, d) => (typeof v === "string" && HEX.test(v) ? v.toUpperCase() : d);
  const out = {};
  if (["none", "music", "podcast", "social", "clean"].includes(o.template)) out.template = o.template;
  const n = o.nowPlaying || {};
  if (n.on) {
    out.nowPlaying = {
      on: true, title: txt(n.title, 60), subtitle: txt(n.subtitle, 60),
      position: ["upper", "center", "lower"].includes(n.position) ? n.position : "center",
      controls: !!n.controls, color: hex(n.color, "#FFFFFF"),
    };
  }
  const stickers = Array.isArray(o.stickers) ? o.stickers : [];
  out.stickers = stickers.slice(0, 3).filter((s) => s && ASSET_ID_RE.test(String(s.asset))).map((s) => ({
    asset: String(s.asset),
    position: SPOTS.includes(s.position) ? s.position : "br",
    size: ["s", "m", "l"].includes(s.size) ? s.size : "m",
    show: ["always", "start", "end"].includes(s.show) ? s.show : "always",
  }));
  const ou = o.outro || {};
  if (ou.asset && ASSET_ID_RE.test(String(ou.asset))) {
    out.outro = { asset: String(ou.asset), seconds: Math.round(Math.min(5, Math.max(1, Number(ou.seconds) || 2.5)) * 10) / 10, bg: hex(ou.bg, "#000000") };
  }
  return out;
}

const kitView = (r) => ({
  id: r.id, name: r.name, isDefault: !!r.is_default,
  config: typeof r.config === "string" ? JSON.parse(r.config) : r.config,
  createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
});

export async function getKit(ownerId, kitId) {
  const r = await qOne(`SELECT * FROM brand_kits WHERE id = ? AND owner_id = ?`, [kitId, ownerId]);
  return r ? kitView(r) : null;
}

export async function defaultKit(ownerId) {
  const r = await qOne(`SELECT * FROM brand_kits WHERE owner_id = ? AND is_default = 1 LIMIT 1`, [ownerId]);
  return r ? kitView(r) : null;
}

// ============================================================== billing (Stripe)
const stripeKey = () => getSetting("STRIPE_SECRET_KEY");
export const billingConfigured = () => !!(stripeKey() && getSetting("STRIPE_PRICE_CREATOR") && getSetting("STRIPE_PRICE_PRO"));
const priceFor = (plan) => (plan === "creator" ? getSetting("STRIPE_PRICE_CREATOR") : plan === "pro" ? getSetting("STRIPE_PRICE_PRO") : null);

async function stripe(pathname, form) {
  const res = await fetch(`https://api.stripe.com/v1/${pathname}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${stripeKey()}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ProductError(502, data.error?.message || `Stripe error (${res.status})`);
  return data;
}

// Stripe-Signature: t=<ts>,v1=<hmac>[,v1=...]; HMAC-SHA256 over "<t>.<raw body>".
export function verifyStripeSignature(rawBody, header, secret, toleranceSec = 300, now = Date.now()) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries([]);
  const v1 = [];
  for (const kv of String(header).split(",")) {
    const [k, v] = kv.split("=");
    if (k === "t") parts.t = v;
    if (k === "v1" && v) v1.push(v);
  }
  if (!parts.t || !v1.length) return false;
  if (Math.abs(now / 1000 - Number(parts.t)) > toleranceSec) return false; // replay window
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");
  return v1.some((sig) => sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)));
}

// Apply one webhook event (idempotent: each event id is processed once).
export async function applyStripeEvent(event) {
  const fresh = await q(`INSERT IGNORE INTO billing_events (id, type, created_at) VALUES (?,?,?)`, [event.id, event.type, Date.now()]);
  if (!fresh.affectedRows) return "duplicate";
  const obj = event.data?.object || {};
  if (event.type === "checkout.session.completed") {
    const userId = obj.client_reference_id;
    const plan = obj.metadata?.plan;
    if (userId && PLANS[plan]) {
      await q(`UPDATE users SET plan = ?, credits = GREATEST(credits, ?), desktop_credits = GREATEST(desktop_credits, ?), stripe_customer_id = COALESCE(?, stripe_customer_id), updated_at = ? WHERE id = ?`,
        [plan, PLANS[plan].credits, PLANS[plan].desktopCredits, obj.customer || null, Date.now(), userId]);
      await q(`UPDATE billing_events SET user_id = ? WHERE id = ?`, [userId, event.id]);
      await trackPayment({ userId, kind: "paid", plan, amountCents: Number(obj.amount_total), currency: obj.currency, eventId: event.id }).catch(() => {});
      return `upgraded ${userId} to ${plan}`;
    }
  }
  // Renewals (optional webhook event invoice.paid): counted for partner commissions.
  if (event.type === "invoice.paid" && obj.billing_reason === "subscription_cycle" && obj.customer) {
    await trackPayment({ customerId: obj.customer, kind: "renewal", amountCents: Number(obj.amount_paid), currency: obj.currency, eventId: event.id }).catch(() => {});
    return "renewal recorded";
  }
  if (event.type === "customer.subscription.deleted" && obj.customer) {
    await trackPayment({ customerId: obj.customer, kind: "churn", eventId: event.id }).catch(() => {});
    await q(`UPDATE users SET plan = 'free', updated_at = ? WHERE stripe_customer_id = ?`, [Date.now(), obj.customer]);
    return "downgraded to free";
  }
  return "ignored";
}

// ============================================================== analytics
function dayKey(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function sourceSeconds(projectId) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, projectId, "manifest.json"), "utf-8"));
    return Number(m.source?.duration) || 0;
  } catch {
    return 0;
  }
}

export function buildAnalytics(projects, publishJobs, days = 30) {
  const now = Date.now();
  const since = now - days * 864e5;
  const series = [];
  for (let i = days - 1; i >= 0; i--) series.push({ day: dayKey(now - i * 864e5), projects: 0, clips: 0, posts: 0 });
  const byDay = Object.fromEntries(series.map((d) => [d.day, d]));

  let clips = 0;
  let clipSeconds = 0;
  let sourceSecs = 0;
  let scoreSum = 0;
  let scored = 0;
  const top = [];
  for (const p of projects) {
    const n = (p.clips || []).length;
    clips += n;
    sourceSecs += p.status === "done" ? sourceSeconds(p.id) : 0;
    for (const c of p.clips || []) {
      clipSeconds += Number(c.duration) || 0;
      if (c.score != null) { scoreSum += c.score; scored += 1; }
      const lead = String(c.transcript || "").trim().split(/\s+/).filter(Boolean);
      top.push({
        projectId: p.id, clipId: c.id,
        // the clip's own title, else its opening words; the source video separately
        title: c.title || (lead.length ? `“${lead.slice(0, 8).join(" ")}${lead.length > 8 ? "…" : ""}”` : c.id),
        projectTitle: p.source?.title || p.source?.name || "",
        score: c.score ?? 0, duration: c.duration, hasThumb: c.hasThumb, version: c.version || 0,
      });
    }
    if (p.createdAt >= since && byDay[dayKey(p.createdAt)]) {
      byDay[dayKey(p.createdAt)].projects += 1;
      byDay[dayKey(p.createdAt)].clips += n;
    }
  }
  const platforms = {};
  const statuses = { published: 0, scheduled: 0, failed: 0, inProgress: 0 };
  for (const j of publishJobs) {
    const pl = (platforms[j.platform] ||= { published: 0, scheduled: 0, failed: 0 });
    if (["published", "inbox"].includes(j.status)) { pl.published += 1; statuses.published += 1; }
    else if (["scheduled", "scheduled_remote"].includes(j.status)) { pl.scheduled += 1; statuses.scheduled += 1; }
    else if (j.status === "failed") { pl.failed += 1; statuses.failed += 1; }
    else statuses.inProgress += 1;
    if (j.createdAt >= since && byDay[dayKey(j.createdAt)]) byDay[dayKey(j.createdAt)].posts += 1;
  }
  top.sort((a, b) => b.score - a.score);
  return {
    totals: {
      projects: projects.length,
      completed: projects.filter((p) => p.status === "done").length,
      clips,
      clipMinutes: Math.round(clipSeconds / 6) / 10,
      sourceMinutes: Math.round(sourceSecs / 6) / 10,
      avgScore: scored ? Math.round((100 * scoreSum) / scored) : null,
      posts: publishJobs.length,
    },
    publishing: { ...statuses, platforms },
    series,
    topClips: top.slice(0, 6).map((c) => ({
      ...c,
      score: Math.round(c.score * 100),
      thumbUrl: c.hasThumb ? `/api/projects/${c.projectId}/clips/${c.clipId}/thumb?v=${c.version}` : null,
    })),
  };
}

// ============================================================== routes
export function mountProductRoutes(app, { wrap, store, publisher }) {
  // Stripe webhook: raw body (signature covers exact bytes). Mount BEFORE json.
  app.post("/api/billing/webhook", express.raw({ type: "application/json", limit: "1mb" }), wrap(async (req, res) => {
    const secret = getSetting("STRIPE_WEBHOOK_SECRET");
    const raw = req.body instanceof Buffer ? req.body.toString("utf-8") : "";
    if (!verifyStripeSignature(raw, req.get("stripe-signature"), secret)) {
      return res.status(400).json({ error: "Invalid signature" });
    }
    const result = await applyStripeEvent(JSON.parse(raw));
    console.log(`[billing] ${result}`);
    res.json({ received: true });
  }));
}

export function mountUserProductRoutes(app, { wrap, store, publisher }) {
  // ---- brand kits
  app.get("/api/brand-kits", requireUser, wrap(async (req, res) => {
    const rows = await q(`SELECT * FROM brand_kits WHERE owner_id = ? ORDER BY is_default DESC, updated_at DESC`, [req.user.id]);
    res.json({ kits: rows.map(kitView), fonts: SAFE_FONTS });
  }));

  app.post("/api/brand-kits", requireUser, wrap(async (req, res) => {
    const name = String(req.body?.name || "").trim().slice(0, 80) || "My brand";
    const cfg = sanitizeKit(req.body?.config);
    const count = await qOne(`SELECT COUNT(*) n FROM brand_kits WHERE owner_id = ?`, [req.user.id]);
    if (Number(count.n) >= MAX_KITS) throw new ProductError(400, `You can keep up to ${MAX_KITS} brand kits.`);
    const id = `bk_${crypto.randomBytes(9).toString("base64url")}`;
    const now = Date.now();
    const isDefault = Number(count.n) === 0 ? 1 : 0;
    await q(`INSERT INTO brand_kits (id, owner_id, name, config, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)`,
      [id, req.user.id, name, JSON.stringify(cfg), isDefault, now, now]);
    res.status(201).json({ kit: await getKit(req.user.id, id) });
  }));

  app.patch("/api/brand-kits/:id", requireUser, wrap(async (req, res) => {
    const kit = await getKit(req.user.id, req.params.id);
    if (!kit) throw new ProductError(404, "Brand kit not found.");
    const name = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 80) || kit.name : kit.name;
    const cfg = req.body?.config !== undefined ? sanitizeKit(req.body.config) : kit.config;
    await q(`UPDATE brand_kits SET name = ?, config = ?, updated_at = ? WHERE id = ? AND owner_id = ?`,
      [name, JSON.stringify(cfg), Date.now(), kit.id, req.user.id]);
    if (req.body?.isDefault === true) {
      await q(`UPDATE brand_kits SET is_default = (id = ?) WHERE owner_id = ?`, [kit.id, req.user.id]);
    }
    res.json({ kit: await getKit(req.user.id, kit.id) });
  }));

  app.delete("/api/brand-kits/:id", requireUser, wrap(async (req, res) => {
    const r = await q(`DELETE FROM brand_kits WHERE id = ? AND owner_id = ?`, [req.params.id, req.user.id]);
    if (!r.affectedRows) throw new ProductError(404, "Brand kit not found.");
    res.json({ ok: true });
  }));

  // ---- analytics (the user's own data only)
  app.get("/api/analytics", requireUser, (req, res) => {
    const days = Math.min(90, Math.max(7, parseInt(req.query.days, 10) || 30));
    const projects = store.list().filter((p) => p.ownerId === req.user.id);
    res.json(buildAnalytics(projects, publisher.list({ ownerId: req.user.id }), days));
  });

  // ---- billing
  app.get("/api/billing", requireUser, (req, res) => {
    res.json({
      user: userView(req.user),
      plans: Object.entries(PLANS).map(([id, p]) => ({ id, ...p })),
      online: billingConfigured(),
      hasCustomer: !!req.user.stripe_customer_id,
    });
  });

  app.post("/api/billing/checkout", requireUser, wrap(async (req, res) => {
    const plan = req.body?.plan;
    if (!["creator", "pro"].includes(plan)) throw new ProductError(400, "Choose the Creator or Pro plan.");
    if (!billingConfigured()) throw new ProductError(503, "Online payments aren't enabled yet. Contact us to upgrade.");
    const session = await stripe("checkout/sessions", {
      mode: "subscription",
      "line_items[0][price]": priceFor(plan),
      "line_items[0][quantity]": "1",
      client_reference_id: req.user.id,
      "metadata[plan]": plan,
      "subscription_data[metadata][plan]": plan,
      ...(req.user.stripe_customer_id ? { customer: req.user.stripe_customer_id } : { customer_email: req.user.email }),
      success_url: `${config.webBaseUrl}/#/billing?success=1`,
      cancel_url: `${config.webBaseUrl}/#/billing?canceled=1`,
      allow_promotion_codes: "true",
    });
    res.json({ url: session.url });
  }));

  app.post("/api/billing/portal", requireUser, wrap(async (req, res) => {
    if (!stripeKey() || !req.user.stripe_customer_id) throw new ProductError(400, "No subscription to manage yet.");
    const s = await stripe("billing_portal/sessions", {
      customer: req.user.stripe_customer_id,
      return_url: `${config.webBaseUrl}/#/billing`,
    });
    res.json({ url: s.url });
  }));
}
