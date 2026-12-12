// Publishing idempotency tests with a mocked fetch (no real platform calls).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "reelforge-pub-"));
process.env.REELFORGE_DATA_DIR = TMP;
process.env.YOUTUBE_CLIENT_ID = "id";
process.env.YOUTUBE_CLIENT_SECRET = "secret";

const { default: youtube } = await import("../src/publish/youtube.js");
const { default: tiktok } = await import("../src/publish/tiktok.js");
const { accounts } = await import("../src/publish/accounts.js");
const { publisher } = await import("../src/publish/service.js");

const FILE = path.join(TMP, "clip.mp4");
fs.writeFileSync(FILE, Buffer.alloc(3000, 7));

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", headers: init.headers || {}, body: init.body });
    return handler(String(url), init, calls.length);
  };
  return calls;
}
const res = (status, body, headers = {}) =>
  new Response(body == null ? null : typeof body === "string" ? body : JSON.stringify(body), { status, headers });

function ctxFor(job) {
  return {
    job,
    account: { handle: "@me" },
    file: FILE,
    size: 3000,
    text: { title: "T #Shorts", description: "D", caption: "T D" },
    accessToken: async () => "tok",
    save: async (patch) => { job.remote = { ...job.remote, ...patch }; },
  };
}

test("YouTube: interrupted upload resumes from the server's offset, one video, one session", async () => {
  const job = { remote: {}, privacy: "private", hashtags: [] };
  // Attempt 1: session created, then the byte upload dies (network error).
  let calls = mockFetch(async (url, init) => {
    if (init.method === "POST") return res(200, {}, { location: "https://upload.example/session-1" });
    throw new Error("socket hang up");
  });
  await assert.rejects(youtube.publish(ctxFor(job)), (e) => e.transient === true);
  assert.equal(job.remote.uploadUrl, "https://upload.example/session-1");
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);

  // Attempt 2: status query says 1000 bytes arrived; we send only the rest.
  calls = mockFetch(async (url, init) => {
    if (init.headers["Content-Range"] === "bytes */3000") return res(308, null, { range: "bytes=0-999" });
    if (init.method === "PUT") return res(200, { id: "vid123" });
    return res(500, {});
  });
  const out = await youtube.publish(ctxFor(job));
  assert.equal(out.status, "published");
  assert.equal(out.url, "https://youtube.com/shorts/vid123");
  assert.equal(calls.filter((c) => c.method === "POST").length, 0, "no second upload session");
  const put = calls.find((c) => c.headers["Content-Range"] === "bytes 1000-2999/3000");
  assert.ok(put, "resumed at byte 1000");
  assert.equal(put.body.length, 2000);

  // Attempt 3 (e.g. crash after success, before recording): no network at all.
  calls = mockFetch(async () => { throw new Error("should not be called"); });
  assert.equal((await youtube.publish(ctxFor(job))).remoteId, "vid123");
});

test("TikTok: retry after a crash reconciles the existing publish_id instead of re-posting", async () => {
  const job = { remote: { publishId: "p_1", uploadUrl: "https://up.example", uploaded: true }, tiktokMode: "direct" };
  const calls = mockFetch(async (url) => {
    if (url.endsWith("/post/publish/status/fetch/")) {
      return res(200, { data: { status: "PUBLISH_COMPLETE", publicaly_available_post_id: [777] }, error: { code: "ok" } });
    }
    return res(500, {});
  });
  const out = await tiktok.publish(ctxFor(job));
  assert.equal(out.status, "published");
  assert.equal(out.url, "https://www.tiktok.com/@me/video/777");
  assert.equal(calls.some((c) => c.url.includes("/video/init/")), false, "never re-initialised");
});

test("TikTok: unaudited app gets a clear message instead of a silent private post", async () => {
  const job = { remote: {}, tiktokMode: "direct", privacy: "PUBLIC_TO_EVERYONE" };
  mockFetch(async (url) => {
    if (url.endsWith("/creator_info/query/")) return res(200, { data: { privacy_level_options: ["SELF_ONLY"] }, error: { code: "ok" } });
    return res(500, {});
  });
  await assert.rejects(tiktok.publish(ctxFor(job)), /Draft mode/);
});

test("service: same clip to the same account is de-duplicated, and accounts are per-user", () => {
  // Seed the account cache directly (no database in unit tests).
  accounts.byId.set("yt_1", {
    id: "yt_1", ownerId: "u_alice", platform: "youtube", externalId: "ch1", name: "Chan",
    tokens: "x", status: "ok", createdAt: 1, updatedAt: 1,
  });
  publisher.tick = async () => {}; // don't run uploads here
  publisher.persist = async () => {}; // no DB in unit tests
  const clip = { id: "clip_01", title: "Hello", aspect: "9:16", duration: 30 };
  const [first] = publisher.create({ ownerId: "u_alice", projectId: "abcdefghijkl", clip, targets: [{ accountId: "yt_1" }] });
  const [second] = publisher.create({ ownerId: "u_alice", projectId: "abcdefghijkl", clip, targets: [{ accountId: "yt_1" }] });
  assert.equal(second.id, first.id);
  assert.equal(second.deduplicated, true);
  const [forced] = publisher.create({ ownerId: "u_alice", projectId: "abcdefghijkl", clip, targets: [{ accountId: "yt_1" }], allowDuplicate: true });
  assert.notEqual(forced.id, first.id);
  assert.equal(first.privacy, "private", "YouTube defaults to private");

  // Another user can't post through Alice's account, nor see or cancel her jobs.
  assert.throws(() => publisher.create({ ownerId: "u_mallory", projectId: "abcdefghijkl", clip, targets: [{ accountId: "yt_1" }] }), /Unknown account/);
  assert.equal(publisher.list({ ownerId: "u_mallory" }).length, 0);
  assert.equal(publisher.cancel(first.id, "u_mallory"), null);
  assert.equal(publisher.list({ ownerId: "u_alice" }).length, 2);
});

test("platform rules stop clips that would fail, before any upload", async () => {
  const { preflight } = await import("../src/publish/service.js");
  assert.match(preflight("facebook", { duration: 130, aspect: "9:16" }), /up to 90 seconds; this clip is 2:10/);
  assert.match(preflight("facebook", { duration: 40, aspect: "16:9" }), /vertical \(9:16\)/);
  assert.equal(preflight("facebook", { duration: 40, aspect: "9:16" }), null);
  assert.match(preflight("instagram", { duration: 1000 }), /15 minutes/);
  assert.match(preflight("tiktok", { duration: 700 }), /10 minutes/);
  assert.match(preflight("youtube", { duration: 2 }), /at least 3 seconds/);
  assert.equal(preflight("youtube", { duration: 300, aspect: "16:9" }), null);
});

test("platform errors are explained, and only logins ask to reconnect", async () => {
  const { explainPublishError } = await import("../src/publish/service.js");
  const yt = explainPublishError({ message: "The user has exceeded the number of videos they may upload." });
  assert.ok(yt.limit && !yt.reconnect && /youtube.com\/verify/.test(yt.msg));
  const ttLimit = explainPublishError({ code: "spam_risk_too_many_posts", message: "x" });
  assert.ok(ttLimit.limit && /daily posting limit/.test(ttLimit.msg));
  const ttAuth = explainPublishError({ code: "access_token_invalid", message: "x" });
  assert.ok(ttAuth.reconnect);
  assert.ok(explainPublishError({ code: "rate_limit_exceeded", message: "x" }).transient);
  const ttReject = explainPublishError({ message: "TikTok rejected the video: duration_check_failed" });
  assert.match(ttReject.msg, /too short or too long/);
  const ig = explainPublishError({ code: 9, subcode: 2207042, message: "x" });
  assert.ok(ig.limit && /50 posts a day/.test(ig.msg));
  assert.ok(explainPublishError({ code: 190, message: "x" }).reconnect);
  assert.ok(explainPublishError({ code: 4, message: "x" }).transient);
  assert.equal(explainPublishError({ message: "Something odd" }).msg, "Something odd");
});

test("claims: a user can record a claim on their own post, others can't", () => {
  publisher.persist = async () => {};
  publisher.tick = async () => {};
  const clip = { id: "clip_09", title: "Claimed", aspect: "9:16", duration: 30 };
  const [j] = publisher.create({ ownerId: "u_alice", projectId: "abcdefghijkl", clip, targets: [{ accountId: "yt_1" }], allowDuplicate: true });
  assert.equal(publisher.setClaim(j.id, "u_mallory", { status: "claimed" }), null);
  assert.throws(() => publisher.setClaim(j.id, "u_alice", { status: "evade" }), /Pick what happened/);
  publisher.setClaim(j.id, "u_alice", { status: "claimed", by: "Studio\u0000 Films", note: "Content ID" });
  let v = publisher.list({ ownerId: "u_alice" }).find((x) => x.id === j.id);
  assert.equal(v.claim.status, "claimed");
  assert.equal(v.claim.by, "Studio  Films");
  publisher.setClaim(j.id, "u_alice", { status: "released" });
  v = publisher.list({ ownerId: "u_alice" }).find((x) => x.id === j.id);
  assert.equal(v.claim.status, "released");
  assert.equal(v.claim.by, "Studio  Films", "earlier details are kept");
  publisher.setClaim(j.id, "u_alice", { status: "none" });
  assert.equal(publisher.list({ ownerId: "u_alice" }).find((x) => x.id === j.id).claim, null);
});

test("series: parts go out in order, spaced by the cadence, each pointing to the next", async () => {
  const { planSeries } = await import("../src/publish/series.js");
  const start = Date.now() + 3600_000;
  const clips = [{ id: "c3", title: "Part 3 of 3" }, { id: "c1", title: "Part 1 of 3" }, { id: "c2", title: "Part 2 of 3" }];
  const plan = planSeries({ clips, start, everyHours: 24, baseTitle: "The Heist\u0000 Explained", hashtags: ["recap", "#movies"], timeZone: "UTC" });
  assert.deepEqual(plan.map((s) => s.clipId), ["c1", "c2", "c3"]);
  assert.equal(plan[2].scheduleAt - plan[0].scheduleAt, 48 * 3600_000);
  assert.equal(plan[0].title, "The Heist Explained | Part 1 of 3");
  assert.match(plan[0].description, /Part 2 is out/);
  assert.match(plan[2].description, /final part/);
  assert.match(plan[1].description, /Part 1 is on the channel/);
  assert.deepEqual(plan[0].hashtags, ["#recap", "#movies"]);
  assert.throws(() => planSeries({ clips, start: Date.now() - 86400_000 }), /future/);
  assert.throws(() => planSeries({ clips, start, everyHours: 5 }), /how often/);
});

test("series: far-off YouTube parts upload a few hours early, not all at once; a series cancels together", () => {
  publisher.persist = async () => {};
  publisher.tick = async () => {};
  const at = Date.now() + 3 * 86400_000;
  const clip = { id: "clip_s1", title: "Part 1 of 2", aspect: "9:16", duration: 40 };
  const [j] = publisher.create({ ownerId: "u_alice", projectId: "abcdefghijkl", clip, allowDuplicate: true,
    targets: [{ accountId: "yt_1", scheduleAt: at, series: { id: "ser_x", part: 1, total: 2 } }] });
  assert.equal(j.status, "scheduled");
  assert.equal(j.nextAttemptAt, at - 3 * 3600_000);
  assert.deepEqual(j.series, { id: "ser_x", part: 1, total: 2 });
  const [soon] = publisher.create({ ownerId: "u_alice", projectId: "abcdefghijkl", clip: { ...clip, id: "clip_s2" }, allowDuplicate: true,
    targets: [{ accountId: "yt_1", scheduleAt: Date.now() + 3600_000, series: { id: "ser_x", part: 2, total: 2 } }] });
  assert.equal(soon.status, "queued", "within 3 h: upload now, YouTube publishes at the time");
  assert.equal(publisher.cancelSeries("ser_x", "u_mallory").length, 0);
  assert.equal(publisher.cancelSeries("ser_x", "u_alice").length, 2);
});

test("series: a part with a hook is titled hook first, part number last", async () => {
  const { planSeries } = await import("../src/publish/series.js");
  const clips = [{ id: "clip_02", partIndex: 2, title: "He finally tells Arthur" }, { id: "clip_01", partIndex: 1, title: "Part 1 of 2" }];
  const plan = planSeries({ clips, start: Date.now() + 3600_000, everyHours: 24, baseTitle: "Merlin" });
  assert.equal(plan[0].title, "Merlin | Part 1 of 2");
  assert.equal(plan[1].title, "He finally tells Arthur (Part 2/2)");
});

test("similar posts: the same moment or the same words on one channel asks first", async () => {
  const { isSimilar, clipSignature } = await import("../src/publish/service.js");
  publisher.persist = async () => {};
  publisher.tick = async () => {};
  const said = "nobody in this country can afford rice any more because inflation ate every naira we saved and the leaders keep telling us to be patient while prices double every month";
  const a = { id: "clip_01", title: "Inflation", aspect: "9:16", duration: 40, start: 100, end: 140, transcript: said };
  publisher.create({ ownerId: "u_alice", projectId: "proj_aaaaaaaa", clip: a, targets: [{ accountId: "yt_1" }], sourceKey: "https://youtu.be/x" });
  // another project of the same podcast, the same moment
  const b = { ...a, id: "clip_03", start: 105, end: 150, transcript: "something else entirely here" };
  assert.throws(() => publisher.create({ ownerId: "u_alice", projectId: "proj_bbbbbbbb", clip: b, targets: [{ accountId: "yt_1" }], sourceKey: "https://youtu.be/x" }),
    (e) => e.code === "similar" && /very similar post/.test(e.message));
  // same words from an upload (no source link)
  const c = { ...a, id: "clip_05", start: 0, end: 40, transcript: `${said} okay` };
  assert.throws(() => publisher.create({ ownerId: "u_alice", projectId: "proj_cccccccc", clip: c, targets: [{ accountId: "yt_1" }] }), (e) => e.code === "similar");
  // posting anyway works
  assert.equal(publisher.create({ ownerId: "u_alice", projectId: "proj_cccccccc", clip: c, targets: [{ accountId: "yt_1" }], allowDuplicate: true }).length, 1);
  // different talk from the same video is fine
  assert.equal(isSimilar(clipSignature(a, "s"), clipSignature({ ...a, start: 300, end: 340, transcript: "a completely different story about football and the weekend match that everyone watched together at home" }, "s")), false);
});
