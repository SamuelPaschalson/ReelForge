import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.REELFORGE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "reelforge-product-"));
const { sanitizeKit, verifyStripeSignature, buildAnalytics, ProductError } = await import("../src/product.js");

test("brand kit: whitelists fields and rejects unsafe values", () => {
  const k = sanitizeKit({ preset: "karaoke", font: "Impact", size: "l", textColor: "#ffffff", position: "top",
    uppercase: 1, watermark: "  @me  ", evil: "<script>", progressColor: "#12ab34" });
  assert.deepEqual(k, { preset: "karaoke", font: "Impact", size: "l", position: "top", uppercase: true,
    textColor: "#FFFFFF", progressColor: "#12AB34", watermark: "@me" });
  assert.throws(() => sanitizeKit({ font: "Comic Sans; rm -rf" }), ProductError);
  assert.throws(() => sanitizeKit({ textColor: "red" }), /colour/);
  assert.throws(() => sanitizeKit({ animation: "explode" }), ProductError);
  assert.throws(() => sanitizeKit({ preset: "nope" }), ProductError);
});

test("stripe webhook signature: valid passes; forged, tampered and replayed fail", () => {
  const secret = "whsec_test_123";
  const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  const now = Date.now();
  const t = Math.floor(now / 1000);
  const sig = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${sig}`, secret, 300, now), true);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${"0".repeat(64)}`, secret, 300, now), false, "forged");
  assert.equal(verifyStripeSignature(body.replace("evt_1", "evt_2"), `t=${t},v1=${sig}`, secret, 300, now), false, "tampered body");
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${sig}`, secret, 300, now + 10 * 60_000), false, "replayed after 10 min");
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${sig}`, "", 300, now), false, "no secret configured");
});

test("analytics: totals, per-platform publishing and daily series", () => {
  const now = Date.now();
  const projects = [
    { id: "p1", status: "done", createdAt: now, clips: [{ id: "clip_01", score: 0.9, duration: 30 }, { id: "clip_02", score: 0.7, duration: 30 }] },
    { id: "p2", status: "error", createdAt: now - 3 * 864e5, clips: [] },
  ];
  const jobs = [
    { platform: "youtube", status: "published", createdAt: now },
    { platform: "youtube", status: "failed", createdAt: now },
    { platform: "tiktok", status: "scheduled", createdAt: now },
  ];
  const a = buildAnalytics(projects, jobs, 7);
  assert.equal(a.totals.projects, 2);
  assert.equal(a.totals.clips, 2);
  assert.equal(a.totals.clipMinutes, 1);
  assert.equal(a.totals.avgScore, 80);
  assert.deepEqual(a.publishing.platforms.youtube, { published: 1, scheduled: 0, failed: 1 });
  assert.equal(a.series.length, 7);
  assert.equal(a.series.at(-1).clips, 2);
  assert.equal(a.topClips[0].score, 90);
});

test("brand kits accept a transparent (none) colour and a full watermark", async () => {
  const { sanitizeKit } = await import("../src/product.js");
  const k = sanitizeKit({
    outlineColor: "none", textColor: "#ffffff", progressColor: "NONE",
    watermarkMode: "logo", watermarkLogo: "AbCdEfGhIjKl1234.png", watermarkPosition: "br",
    watermarkMotion: "hop", watermarkEvery: 99, watermarkOpacity: 0.05,
  });
  assert.equal(k.outlineColor, "none");
  assert.equal(k.progressColor, "none");
  assert.equal(k.textColor, "#FFFFFF");
  assert.equal(k.watermarkMode, "logo");
  assert.equal(k.watermarkEvery, 60);
  assert.equal(k.watermarkOpacity, 0.1);
  assert.throws(() => sanitizeKit({ watermarkLogo: "../../etc/passwd" }));
  assert.equal(sanitizeKit({ watermarkMode: "logo" }).watermarkMode, "none"); // no logo uploaded
});
