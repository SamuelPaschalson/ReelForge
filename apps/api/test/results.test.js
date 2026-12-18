// Results: comparing what works, and reading numbers back from YouTube (faked).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.REELFORGE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "rindrow-res-"));
const { analyse, settingsFrom, titleKind, lengthBucket } = await import("../src/insights.js");
const { refreshStats, dueJobs, expireStats } = await import("../src/results.js");
const { accounts } = await import("../src/publish/accounts.js");

const post = (views, f, title = "A thing happened", extra = {}) => ({ views, title, features: { mode: "clips", captionStyle: "bold_center", duration: 30, ...f }, createdAt: Date.UTC(2026, 11, 1, 19), ...extra });

test("title styles and lengths read the way people talk about them", () => {
  assert.equal(titleKind("Who sent you here? #Shorts"), "A question");
  assert.equal(titleKind("Part 5 of 7"), "Starts with the part number");
  assert.equal(titleKind("You live around here"), "Speaks to the viewer");
  assert.equal(lengthBucket(28), "20 to 35 s");
});

test("a clear winner with enough posts becomes a finding and a setting; thin evidence doesn't", () => {
  const posts = [
    post(900, { coldOpen: true }), post(700, { coldOpen: true }), post(1100, { coldOpen: true }),
    post(40, { coldOpen: false }), post(60, { coldOpen: false }), post(30, { coldOpen: false }),
    post(5000, { captionStyle: "neon" }), // one viral post with neon: not enough to recommend neon
  ];
  const r = analyse(posts);
  assert.equal(r.n, 7);
  const opening = r.findings.find((f) => f.key === "opening");
  assert.ok(opening && opening.value === "Hook opener", "hook openers win");
  assert.match(opening.text, /How it opens: "Hook opener" gets \d+(\.\d)?x the views/);
  assert.notEqual(r.recommend.captions, "Neon");
  assert.equal(settingsFrom(r.recommend).coldOpen, true);
});

test("posting time is read in the user's time zone", () => {
  const at = Date.UTC(2026, 11, 1, 19); // 19:00 UTC = 20:00 in Lagos (UTC+1)
  const r = analyse([post(10, {}, "x", { createdAt: at })], { tzOffsetMin: -60 });
  assert.equal(r.groups.find((g) => g.key === "time").rows[0].value, "Evening (16 to 21)");
});

test("stats come back from YouTube in batches, with watch time when the channel allowed it", async () => {
  accounts.byId.set("yt_r", { id: "yt_r", ownerId: "u_r", platform: "youtube", name: "Chan", status: "ok", createdAt: 1, updatedAt: 1 });
  const now = Date.now();
  const jobs = Array.from({ length: 60 }, (_, i) => ({
    id: `j${i}`, ownerId: "u_r", accountId: "yt_r", platform: "youtube", status: "published", createdAt: now - 86400_000,
    result: { remoteId: `vid${String(i).padStart(8, "0")}` },
  }));
  jobs.push({ id: "old", ownerId: "u_r", accountId: "yt_r", platform: "youtube", status: "published", createdAt: now - 100 * 86400_000, result: { remoteId: "oldvideo000" } });
  const updates = [];
  const publisher = { jobs, update: (j, patch) => { Object.assign(j, patch); updates.push(j.id); } };
  const calls = [];
  const getJsonFn = async (url) => {
    calls.push(url);
    if (url.includes("youtubeanalytics")) return { rows: [["vid00000001", 10, 64.25, 18]] };
    const ids = new URL(url).searchParams.get("id").split(",");
    return { items: ids.map((id) => ({ id, statistics: { viewCount: "120", likeCount: "7" } })) };
  };
  const r = await refreshStats({ publisher, now, getJsonFn, tokenFn: async () => ({ access_token: "t", scope: "youtube.readonly yt-analytics.readonly" }) });
  assert.equal(r.updated, 60);
  assert.equal(calls.filter((u) => u.includes("/v3/videos")).length, 2, "50 videos per request");
  assert.ok(!updates.includes("old"), "older than 90 days is left alone");
  assert.deepEqual(jobs[1].stats, { views: 120, likes: 7, comments: 0, avgViewPct: 64.3, avgViewS: 18, at: now });
  assert.equal(dueJobs(jobs, { now: now + 3600_000 }).length, 0, "not again for 6 hours");
});

test("YouTube numbers are never kept over 30 days without a refresh, or after the channel is disconnected", () => {
  const now = Date.now();
  const jobs = [
    { id: "fresh", accountId: "a1", stats: { views: 5, at: now - 86400_000 } },
    { id: "stale", accountId: "a1", stats: { views: 5, at: now - 31 * 86400_000 } },
    { id: "gone", accountId: "a2", stats: { views: 5, at: now } },
  ];
  const publisher = { jobs, update: (j, patch) => Object.assign(j, patch) };
  assert.equal(expireStats(publisher, { now, accountOk: (id) => id === "a1" }), 2);
  assert.deepEqual(jobs.map((j) => !!j.stats), [true, false, false]);
});

test("B-roll is compared only on posts that recorded it", () => {
  const ps = [
    ...[900, 1000, 1100].map((v) => post(v, { broll: "light" })),
    ...[300, 400, 350].map((v) => post(v, { broll: "off" })),
    post(5000, {}), // older post: unknown, left out of this comparison
  ];
  const r = analyse(ps);
  const g = r.groups.find((x) => x.key === "broll");
  assert.deepEqual(g.rows.map((x) => [x.value, x.n]), [["With B-roll", 3], ["No B-roll", 3]]);
  assert.equal(r.recommend.broll, "With B-roll");
  assert.equal(settingsFrom(r.recommend).broll, "light");
});
