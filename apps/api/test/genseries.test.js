// Generation series: topic parsing, slot/cap logic, and a full run with fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.REELFORGE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "rindrow-gs-"));
const { GenSeries, GenSeriesError, parseTopics, nextTopicIndex, overDailyCap, view } = await import("../src/genseries.js");

// A fresh user id per test so the shared on-disk store doesn't let one test's
// series count against MAX_PER_USER in the next.
let uid = 0;
const mkUser = () => ({ id: `u${uid++}`, plan: "pro", credits: 10000 });
const USER = mkUser();
const baseBody = {
  topics: "Why the sky is blue\nHow bees make honey\nThe history of coffee",
  everyHours: 24, anchor: new Date(Date.now() + 3600_000).toISOString(),
  accountIds: ["acc1"], approval: "auto", style: "facts",
};
const accountOk = () => true;

test("topics: cleaned, de-duped, blanks and dupes dropped, capped", () => {
  const t = parseTopics("  Coffee  \ncoffee\n\n  \nTea\nhi");  // 'hi' too short
  assert.deepEqual(t, ["Coffee", "Tea"]);
  assert.equal(parseTopics(Array(200).fill().map((_, i) => `Topic number ${i}`)).length, 60);
});

test("create validates topics, accounts and cadence", () => {
  const gs = new GenSeries();
  assert.throws(() => gs.create(USER, { ...baseBody, topics: "" }, { accountOk }), /at least one topic/i);
  assert.throws(() => gs.create(USER, { ...baseBody, accountIds: [] }, { accountOk }), /at least one channel/i);
  assert.throws(() => gs.create(USER, { ...baseBody, everyHours: 5 }, { accountOk }), /how often/i);
  const s = gs.create(USER, baseBody, { accountOk });
  assert.equal(s.status, "active");
  assert.equal(s.topics.length, 3);
  assert.equal(s.cursor, 0);
  assert.equal(s.format, "story");
  assert.equal(view(s).topicsLeft, 3);
});

test("only MAX_PER_USER series per account", () => {
  const gs = new GenSeries();
  const u = mkUser();
  for (let i = 0; i < 3; i++) gs.create(u, { ...baseBody, name: `S${i}` }, { accountOk });
  assert.throws(() => gs.create(u, baseBody, { accountOk }), /up to 3/);
});

test("daily cap counts videos started in the last 24h", () => {
  const now = Date.now();
  const s = { maxPerDay: 1, runs: [{ startedAt: now - 1000 }] };
  assert.equal(overDailyCap(s, now), true);
  assert.equal(overDailyCap({ maxPerDay: 2, runs: [{ startedAt: now - 1000 }] }, now), false);
  assert.equal(overDailyCap({ maxPerDay: 1, runs: [{ startedAt: now - 48 * 3600_000 }] }, now), false);
});

// ---- a full run, driven by fakes, one tick at a time ----

function harness(user) {
  const projects = new Map();
  let nextId = 0;
  const deps = {
    loadUser: async () => user,
    getProject: (id) => projects.get(id) || null,
    startProject: async () => { const id = `p${nextId++}`; projects.set(id, { id, status: "running", clips: [] }); return { id }; },
    schedule: async () => 1,
  };
  const finish = (id, status = "done") => projects.set(id, { ...projects.get(id), status, clips: [{ id: "clip_01" }] });
  return { deps, projects, finish };
}

test("auto series: starts a video per slot, posts it, advances the topic cursor", async () => {
  const gs = new GenSeries();
  const u = mkUser();
  const s = gs.create(u, { ...baseBody, anchor: new Date(Date.now() - 1000).toISOString() }, { accountOk });
  const { deps, finish } = harness(u);

  await gs.tick(deps);                                   // slot due -> start topic 1
  assert.equal(s.cursor, 1);
  let run = s.runs[0];
  assert.equal(run.status, "making");
  assert.equal(nextTopicIndex(s) >= 0, true);

  finish(run.projectId);                                 // the video is ready
  await gs.tick(deps);                                   // schedule its posts; daily cap blocks a 2nd start
  assert.equal(s.runs[0].status, "scheduled");
  assert.equal(s.runs[0].posts, 1);
  assert.equal(s.cursor, 1, "maxPerDay 1: no second start today");
});

test("review series: finished videos wait for approval, then post", async () => {
  const gs = new GenSeries();
  const u = mkUser();
  const s = gs.create(u, { ...baseBody, approval: "review", maxPerDay: 4,
    anchor: new Date(Date.now() - 1000).toISOString() }, { accountOk });
  const { deps, finish } = harness(u);

  await gs.tick(deps);
  const run = s.runs[0];
  finish(run.projectId);
  await gs.tick(deps);
  assert.equal(s.runs.find((r) => r.id === run.id).status, "review");

  await gs.approveRun(u, s.id, run.id, deps, true);
  assert.equal(s.runs.find((r) => r.id === run.id).status, "scheduled");
});

test("two failures in a row pause the series", async () => {
  const gs = new GenSeries();
  const u = mkUser();
  const s = gs.create(u, { ...baseBody, maxPerDay: 4,
    anchor: new Date(Date.now() - 1000).toISOString() }, { accountOk });
  const { deps, projects } = harness(u);

  await gs.tick(deps);
  projects.set(s.runs[0].projectId, { ...projects.get(s.runs[0].projectId), status: "error", error: "bad key" });
  s.nextRunAt = Date.now() - 1;                          // let the next slot fire
  await gs.tick(deps);                                   // 1st failure recorded, 2nd topic starts
  projects.set(s.runs[0].projectId, { ...projects.get(s.runs[0].projectId), status: "error", error: "bad key" });
  await gs.tick(deps);                                   // 2nd failure -> pause

  assert.equal(s.status, "paused");
  assert.match(s.lastError, /two videos in a row/i);
});

test("out of credits pauses the series", async () => {
  const gs = new GenSeries();
  const u = mkUser();
  const s = gs.create(u, { ...baseBody, anchor: new Date(Date.now() - 1000).toISOString() }, { accountOk });
  const deps = {
    loadUser: async () => u,
    getProject: () => null,
    startProject: async () => { throw new GenSeriesError(402, "Not enough credits for the next video."); },
    schedule: async () => 0,
  };
  await gs.tick(deps);
  assert.equal(s.status, "paused");
  assert.match(s.lastError, /credits/i);
});

test("a series finishes once every topic has run", async () => {
  const gs = new GenSeries();
  const u = mkUser();
  const s = gs.create(u, { topics: "Only topic here", everyHours: 24, maxPerDay: 4,
    anchor: new Date(Date.now() - 1000).toISOString(), accountIds: ["a"] }, { accountOk });
  const { deps, finish } = harness(u);
  await gs.tick(deps);
  finish(s.runs[0].projectId);
  await gs.tick(deps);                                   // posts it, no topics left
  await gs.tick(deps);                                   // nothing to start -> done
  assert.equal(s.status, "done");
  assert.equal(view(s).nextRunAt, null);
});
