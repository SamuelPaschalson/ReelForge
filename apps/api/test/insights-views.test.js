import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse, describe } from "../src/insights.js";
import { fitsLane as apiFits } from "../src/laneMatch.js";
import { fitsLane as webFits } from "../../web/src/laneMatch.js";

const lane = { lane: "African podcasts", keywords: "business" };
const post = (title, views, extra = {}) => ({ title, views, features: { mode: "clips", duration: 40, aspect: "9:16", ...extra }, createdAt: 0 });

test("posts are grouped by niche, Short or long, and the title angle picked", () => {
  const d = describe(post("Glitch Africa podcast: the deal", 10, { titleAngle: "Curiosity" }), 0, lane);
  assert.equal(d.niche, "In your niche");
  assert.equal(d.shape, "Short");
  assert.equal(d.angle, "Curiosity");
  const long = describe(post("Marvel trailer", 1, { duration: 600, aspect: "16:9" }), 0, lane);
  assert.equal(long.niche, "Off your niche");
  assert.equal(long.shape, "Long video");
  assert.equal(long.angle, null);
  assert.equal(describe(post("x y", 1), 0, null).niche, null); // no niche saved: no comparison
});

test("in-niche posts winning shows as a finding, and the best angle is recommended", () => {
  const posts = [
    ...[900, 1400, 700].map((v) => post("African business podcast clip", v, { titleAngle: "Curiosity" })),
    ...[5, 9, 3].map((v) => post("Marvel Iron Man trailer", v, { titleAngle: "Bold claim" })),
  ];
  const r = analyse(posts, { lane });
  assert.equal(r.recommend.niche, "In your niche");
  assert.equal(r.recommend.angle, "Curiosity");
  assert.ok(r.findings.some((f) => f.key === "niche"));
});

test("the API and web copies of the niche check agree", () => {
  for (const t of ["Glitch Africa podcast", "Iron Man trailer", "IMG_1234", "", "Business talk with founders"]) {
    assert.equal(apiFits(t, lane), webFits(t, lane));
  }
});
