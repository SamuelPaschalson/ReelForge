// Spending safety: price quotes and their one-time confirm token (GENERATION.md §7).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.REELFORGE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "rindrow-spend-"));
const { issueQuote, verifyQuote, spendQuote, consumeQuote, QuoteError } = await import("../src/quote.js");
const { hmac } = await import("../src/crypto.js");

// Build a token exactly as quote.js does, so a test can forge a valid signature
// over any payload (e.g. an already-expired one) using the same server key.
function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmac(body)}`;
}

const clips = { mode: "clips", n: 8, broll: "off" };

test("a quote prices the job and carries a token", () => {
  const q = issueQuote({ userId: "u1", durationSec: 120, options: clips });
  assert.ok(q.total > 0, "has a credit total");
  assert.ok(Array.isArray(q.items) && q.items.length);
  assert.match(q.token, /^[\w-]+\.[\w-]+$/, "token is payload.signature");
  assert.ok(q.expiresAt > Date.now());
});

test("verify returns the frozen price without spending; spend is one-time", () => {
  const q = issueQuote({ userId: "u1", durationSec: 60, options: clips });
  const v1 = verifyQuote(q.token, { userId: "u1" });
  assert.equal(v1.credits, q.total);
  // Verify again: still fine, because verify alone does not spend the token.
  assert.doesNotThrow(() => verifyQuote(q.token, { userId: "u1" }));
  spendQuote(v1);
  // Now it is spent: verify refuses it.
  assert.throws(() => verifyQuote(q.token, { userId: "u1" }), /already used/i);
});

test("consume verifies and spends in one step; a second use is refused", () => {
  const q = issueQuote({ userId: "u2", durationSec: 30, options: clips });
  assert.equal(consumeQuote(q.token, { userId: "u2" }).credits, q.total);
  assert.throws(() => consumeQuote(q.token, { userId: "u2" }), QuoteError);
});

test("a quote is tied to the account it was issued for", () => {
  const q = issueQuote({ userId: "owner", durationSec: 60, options: clips });
  assert.throws(() => verifyQuote(q.token, { userId: "someone-else" }), /different account/i);
});

test("a tampered or garbage token is rejected", () => {
  const q = issueQuote({ userId: "u3", durationSec: 60, options: clips });
  const [body] = q.token.split(".");
  assert.throws(() => verifyQuote(`${body}.deadbeef`, { userId: "u3" }), QuoteError);
  assert.throws(() => verifyQuote("not-a-token", { userId: "u3" }), QuoteError);
  assert.throws(() => verifyQuote("", { userId: "u3" }), QuoteError);
});

test("an expired quote is refused", () => {
  // A correctly-signed token whose expiry is in the past.
  const token = signToken({ u: "u4", c: 10, n: "nonce-expired", exp: Date.now() - 1000 });
  assert.throws(() => verifyQuote(token, { userId: "u4" }), /expired/i);
});

test("the credit price inside the token cannot be altered", () => {
  const q = issueQuote({ userId: "u5", durationSec: 60, options: clips });
  const [body] = q.token.split(".");
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf-8"));
  // Flip the price to 0 and re-base64 the body, keeping the OLD signature.
  const forgedBody = Buffer.from(JSON.stringify({ ...payload, c: 0 })).toString("base64url");
  assert.throws(() => verifyQuote(`${forgedBody}.${q.token.split(".")[1]}`, { userId: "u5" }), QuoteError);
});
