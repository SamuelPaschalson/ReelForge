import { test } from "node:test";
import assert from "node:assert/strict";
import { fitsLane } from "../../web/src/laneMatch.js";

const lane = { lane: "African podcasts", keywords: "business, politics" };

test("a video fits the niche by shared words, not exact ones", () => {
  assert.equal(fitsLane("Glitch Africa podcast with Peter Obi", lane), true);
  assert.equal(fitsLane("How inflation killed our business", lane), true);
  assert.equal(fitsLane("Marvel's Iron Man | Official Reveal Trailer", lane), false);
  assert.equal(fitsLane("The Secret Sorcerer of Camelot", { lane: "movie recaps" }), false);
  assert.equal(fitsLane("Merlin recap: the poisoned chalice", { lane: "movie recaps" }), true);
});

test("nothing to compare says nothing", () => {
  assert.equal(fitsLane("Anything at all here", { lane: "" }), null);
  assert.equal(fitsLane("IMG_1234", lane), null);
  assert.equal(fitsLane("", lane), null);
});
