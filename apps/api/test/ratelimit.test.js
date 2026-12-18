import { test } from "node:test";
import assert from "node:assert/strict";
import { rateLimiter } from "../src/security.js";

function run(mw, req) {
  let status = 200;
  const res = { set() {}, status(s) { status = s; return this; }, json() { return this; } };
  let passed = false;
  mw(req, res, () => { passed = true; });
  return passed ? 200 : status;
}

test("a flood from one address gets 429s; others are unaffected; the window resets", () => {
  let t = 0;
  const mw = rateLimiter({ max: 5, writeMax: 2, now: () => t });
  const get = { ip: "1.1.1.1", method: "GET" };
  for (let i = 0; i < 5; i++) assert.equal(run(mw, get), 200);
  assert.equal(run(mw, get), 429);
  assert.equal(run(mw, { ip: "2.2.2.2", method: "GET" }), 200);
  t = 61_000;
  assert.equal(run(mw, get), 200);
});

test("writes have their own smaller budget", () => {
  const mw = rateLimiter({ max: 100, writeMax: 2, now: () => 0 });
  const post = { ip: "3.3.3.3", method: "POST" };
  assert.equal(run(mw, post), 200);
  assert.equal(run(mw, post), 200);
  assert.equal(run(mw, post), 429);
  assert.equal(run(mw, { ip: "3.3.3.3", method: "GET" }), 429); // the address is over budget for now
});
