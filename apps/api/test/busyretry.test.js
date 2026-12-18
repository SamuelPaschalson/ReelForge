import { test } from "node:test";
import assert from "node:assert/strict";
import { busyRetry } from "../src/jobs.js";

test("a busy AI waits and tries again, with growing waits, then gives up", () => {
  const err = "Gemini is busy right now. Your Claude key was refused. Update it in Account settings.";
  assert.equal(busyRetry(err, 0, 0).mins, 2);
  assert.equal(busyRetry(err, 1, 0).retryAt, 5 * 60_000);
  assert.equal(busyRetry(err, 3, 0).mins, 20);
  assert.equal(busyRetry(err, 4, 0), null);
});

test("real failures still fail", () => {
  assert.equal(busyRetry("Your Claude key was refused. Update it in Account settings.", 0), null);
  assert.equal(busyRetry("This video has too little speech to recap.", 0), null);
});
