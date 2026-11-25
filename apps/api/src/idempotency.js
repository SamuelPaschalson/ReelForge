// Idempotency keys: a client that retries a request (flaky network, double
// click, page reload mid-submit) gets the ORIGINAL result back instead of a
// second job / a second post. Keys are persisted so this survives restarts.
//
// Contract (same shape as the Stripe-style header most APIs use):
//   Idempotency-Key: <client-generated, 8-128 chars>
//   same key + same request fingerprint -> the stored result, HTTP 200
//   same key + DIFFERENT request         -> 422 (key reuse bug on the client)
import crypto from "node:crypto";
import path from "node:path";

import { readJson, writeJsonAtomic } from "./fsutil.js";

const TTL_MS = 24 * 60 * 60 * 1000;
const KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;

export class IdempotencyConflict extends Error {}

export class IdempotencyStore {
  constructor(dataDir) {
    this.file = path.join(dataDir, "idempotency.json");
    this.map = new Map(Object.entries(readJson(this.file, {}) || {}));
    this.prune();
  }

  static fingerprint(scope, payload) {
    return crypto.createHash("sha256").update(scope).update(JSON.stringify(payload ?? null)).digest("hex").slice(0, 32);
  }

  static readKey(req) {
    const key = req.get("idempotency-key");
    if (!key) return null;
    if (!KEY_RE.test(key)) throw new IdempotencyConflict("Idempotency-Key must be 8-128 chars of [A-Za-z0-9_.:-].");
    return key;
  }

  prune() {
    const now = Date.now();
    for (const [k, v] of this.map) if (now - v.at > TTL_MS) this.map.delete(k);
  }

  lookup(scope, key, fingerprint) {
    if (!key) return null;
    const hit = this.map.get(`${scope}:${key}`);
    if (!hit) return null;
    if (hit.fp !== fingerprint) {
      throw new IdempotencyConflict("This Idempotency-Key was already used for a different request.");
    }
    return hit.result;
  }

  remember(scope, key, fingerprint, result) {
    if (!key) return;
    this.map.set(`${scope}:${key}`, { fp: fingerprint, result, at: Date.now() });
    this.prune();
    writeJsonAtomic(this.file, Object.fromEntries(this.map));
  }
}
