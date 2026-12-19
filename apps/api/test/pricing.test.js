import { test } from "node:test";
import assert from "node:assert/strict";
import { PRICING, creditBreakdown } from "../src/credits.js";
import { creditBreakdown as webBreakdown } from "../../web/src/pricing.js";

const cost = (durationSec, options) => creditBreakdown({ durationSec, options }).total;

test("starting prices by type of video", () => {
  assert.equal(cost(120, { mode: "clips", n: 8 }), 5); // 3 + 2 min
  assert.equal(cost(30 * 60, { mode: "clips", n: 8 }), 33);
  assert.equal(cost(10, { mode: "clips" }), 4); // never below 3 + 1
  assert.equal(cost(0, { mode: "story", story: { minutes: 1 } }), 5);
  assert.equal(cost(0, { mode: "story", story: { minutes: 3 } }), 15);
  assert.equal(cost(0, { mode: "story", story: { minutes: 0.5 } }), 5);
  assert.equal(cost(45 * 60, { mode: "recap" }), 40);
  assert.equal(cost(120 * 60, { mode: "recap" }), 60);
  assert.equal(cost(120 * 60, { mode: "recap", recapStrength: "commentary" }), 70);
  assert.equal(cost(120 * 60, { mode: "recap", recapDub: true }), 10);
});

test("add-ons", () => {
  assert.equal(cost(120, { mode: "clips", n: 14 }), 9); // 4 extra clips
  assert.equal(cost(120, { mode: "parts", n: 14 }), 5); // parts aren't counted as clips
  assert.equal(cost(120, { mode: "clips", n: 8, broll: "more" }), 8);
  assert.equal(cost(120, { mode: "clips", n: 8, captionLang: "es" }), 10);
});

test("the web summary charges the same as the server", () => {
  const cases = [
    [120, { mode: "clips", n: 14, broll: "more", captionLang: "fr" }],
    [5000, { mode: "recap", recapStrength: "commentary" }],
    [0, { mode: "story", story: { script: "word ".repeat(400) } }],
    [0, { mode: "parts" }],
  ];
  for (const [durationSec, options] of cases) {
    assert.deepEqual(webBreakdown(PRICING, { durationSec, options }), creditBreakdown({ durationSec, options }));
  }
});
