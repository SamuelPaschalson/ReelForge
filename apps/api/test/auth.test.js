// Auth & security unit tests (no database needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.REELFORGE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "reelforge-auth-"));

const { hashPassword, verifyPassword, sha256, randomToken } = await import("../src/crypto.js");
const { parseCookies, validateSignup, Limiter, csrfGuard, clampModel, allowedModels, userView, AuthError } = await import("../src/auth.js");

test("passwords: scrypt hash verifies, wrong password fails, salts differ", () => {
  const h1 = hashPassword("correct horse battery");
  const h2 = hashPassword("correct horse battery");
  assert.notEqual(h1, h2, "per-user salt");
  assert.ok(h1.startsWith("scrypt$"));
  assert.equal(verifyPassword("correct horse battery", h1), true);
  assert.equal(verifyPassword("wrong", h1), false);
  assert.equal(verifyPassword("anything", "garbage"), false);
  assert.equal(verifyPassword("anything", null), false);
});

test("session tokens are random and only their hash is stored", () => {
  const t = randomToken(32);
  assert.ok(t.length >= 43);
  assert.notEqual(t, randomToken(32));
  assert.equal(sha256(t).length, 64);
  assert.notEqual(sha256(t), t);
});

test("signup validation rejects bad input and weak passwords", () => {
  assert.deepEqual(validateSignup({ name: " Ada ", email: " ADA@Example.com ", password: "long enough pw" }),
    { name: "Ada", email: "ada@example.com", password: "long enough pw" });
  assert.throws(() => validateSignup({ name: "A", email: "a@b.co", password: "long enough pw" }), AuthError);
  assert.throws(() => validateSignup({ name: "Ada", email: "not-an-email", password: "long enough pw" }), /valid email/);
  assert.throws(() => validateSignup({ name: "Ada", email: "a@b.co", password: "short" }), /8 characters/);
  assert.throws(() => validateSignup({ name: "Ada", email: "a@b.co", password: "password" }), /easy to guess/);
  assert.throws(() => validateSignup({ name: "Ada", email: "a@b.co", password: "aaaaaaaaaa" }), /easy to guess/);
});

test("cookie parsing handles spacing, encoding and junk", () => {
  assert.deepEqual(parseCookies("a=1; rf_session=abc%20def ;  junk; =x"), { a: "1", rf_session: "abc def" });
  assert.deepEqual(parseCookies(undefined), {});
});

test("rate limiter blocks after the limit and resets", () => {
  const l = new Limiter(3, 60_000);
  l.hit("k"); l.hit("k"); l.hit("k");
  assert.throws(() => l.hit("k"), (e) => e.status === 429);
  l.reset("k");
  assert.doesNotThrow(() => l.hit("k"));
});

test("CSRF guard blocks foreign origins on writes, allows reads and same-site", () => {
  const run = (method, origin) => {
    let status = 200;
    const res = { status: (s) => ({ json: () => { status = s; } }) };
    let passed = false;
    csrfGuard({ method, get: (h) => (h === "origin" ? origin : undefined) }, res, () => { passed = true; });
    return passed ? "next" : status;
  };
  assert.equal(run("POST", "https://evil.example"), 403);
  assert.equal(run("DELETE", "https://evil.example"), 403);
  assert.equal(run("GET", "https://evil.example"), "next");
  assert.equal(run("POST", "http://localhost:5173"), "next");
  assert.equal(run("POST", undefined), "next");
});

test("plans gate transcription models", () => {
  assert.deepEqual(allowedModels("free"), ["base"]);
  assert.equal(clampModel("medium", "free"), "base");
  assert.equal(clampModel("small", "creator"), "small");
  // Max moved from "medium" to "large-v3-turbo"; older clients asking for "medium" get the new Max.
  assert.equal(clampModel("large-v3-turbo", "pro"), "large-v3-turbo");
  assert.equal(clampModel("medium", "pro"), "large-v3-turbo");
  assert.equal(clampModel("medium", "unknown-plan"), "base");
});

test("public user view never exposes the password hash", () => {
  const v = userView({ id: "u_1", email: "a@b.co", name: "A", role: "user", plan: "free", status: "active",
    credits: 50, password_hash: "scrypt$secret", google_id: null, created_at: 1 });
  assert.equal(JSON.stringify(v).includes("scrypt"), false);
  assert.equal(v.hasPassword, true);
  assert.equal(v.planLabel, "Free");
});
