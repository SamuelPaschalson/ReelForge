// Price quotes with a one-time confirm token (spending safety, GENERATION.md §7).
//
// Before a paid job starts, the client fetches a quote from POST /api/quote and
// gets back the credit price plus a signed token. It sends the token when it
// starts the job. The token proves the user accepted the price that was shown,
// and it can be spent only once: a second submit with the same token (a
// double-click, a stale retry, or a public-API caller without an idempotency
// key) is refused, so the same video is never paid for twice by accident.
//
// The balance check and the daily cap in server.js are the hard spend gates;
// this is the confirm/anti-duplicate layer on top, and the shape the future
// public REST API will reuse (quote -> token -> start).
import crypto from "node:crypto";
import path from "node:path";

import { DATA_DIR } from "./paths.js";
import { readJson, writeJsonAtomic } from "./fsutil.js";
import { hmac } from "./crypto.js";
import { creditBreakdown } from "./credits.js";

const TTL_MS = 30 * 60 * 1000; // a quote is good for 30 minutes
const INVALID = "That price quote isn't valid any more. Refresh the page and try again.";

export class QuoteError extends Error {
  constructor(message) { super(message); this.status = 400; this.code = "quote_invalid"; }
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmac(body)}`;
}

// Decode and authenticate a token. Throws QuoteError on any tampering, so the
// payload is trustworthy once this returns.
function open(token) {
  const [body, mac] = String(token || "").split(".");
  if (!body || !mac) throw new QuoteError(INVALID);
  const got = Buffer.from(mac);
  const want = Buffer.from(hmac(body));
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) throw new QuoteError(INVALID);
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf-8"));
  } catch {
    throw new QuoteError(INVALID);
  }
}

// The nonces of quotes already spent, so a token can't be reused. Persisted and
// pruned by expiry, like the idempotency store.
class UsedQuotes {
  constructor(dir) {
    this.file = path.join(dir, "quotes-used.json");
    this.map = new Map(Object.entries(readJson(this.file, {}) || {}));
    this.prune();
  }
  prune() {
    const now = Date.now();
    for (const [k, exp] of this.map) if (exp <= now) this.map.delete(k);
  }
  has(nonce) { this.prune(); return this.map.has(nonce); }
  spend(nonce, exp) {
    this.prune();
    this.map.set(nonce, exp);
    writeJsonAtomic(this.file, Object.fromEntries(this.map));
  }
}

let used = null;
const store = () => (used ||= new UsedQuotes(DATA_DIR));

// Issue a quote for this user: the credit breakdown plus a token to send back.
export function issueQuote({ userId, durationSec = 0, options = {} }) {
  const breakdown = creditBreakdown({ durationSec, options });
  const exp = Date.now() + TTL_MS;
  const payload = { u: String(userId), c: breakdown.total, n: crypto.randomBytes(12).toString("base64url"), exp };
  return { ...breakdown, token: sign(payload), expiresAt: exp };
}

// Check a token belongs to this user, hasn't expired and hasn't been spent.
// Does NOT spend it, so a request that later fails doesn't burn the token: call
// spendQuote once the job is safely started. Throws QuoteError if unusable.
export function verifyQuote(token, { userId }) {
  const p = open(token);
  if (p.u !== String(userId)) throw new QuoteError("That price quote was for a different account.");
  if (!(Number(p.exp) > Date.now())) throw new QuoteError("That price quote has expired. Refresh the page and try again.");
  if (store().has(p.n)) throw new QuoteError("That price quote was already used. Refresh the page to start again.");
  return { credits: Number(p.c) || 0, nonce: p.n, exp: Number(p.exp) };
}

// Mark a verified quote as spent (one-time). Call after the job is enqueued.
export function spendQuote({ nonce, exp }) {
  if (nonce && exp) store().spend(nonce, exp);
}

// Verify and spend in one step (for callers that commit immediately).
export function consumeQuote(token, { userId }) {
  const v = verifyQuote(token, { userId });
  spendQuote(v);
  return v;
}
