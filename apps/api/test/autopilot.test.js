// Autopilot: link parsing, the YouTube feed, posting slots and a full run with fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.REELFORGE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "rindrow-ap-"));
const { Autopilots, parseSourceUrl, parseFeed, nextSlots, postsFor } = await import("../src/autopilot.js");

const CH = "UC1234567890abcdefghijkl";
const feed = (ids) => `<?xml version="1.0"?><feed><title>Station &amp; Nine</title>${ids.map((id, i) => `
  <entry><yt:videoId>${id}</yt:videoId><title>Episode ${i} &quot;live&quot;</title><published>2026-12-0${9 - i}T10:00:00+00:00</published></entry>`).join("")}</feed>`;

test("links: channels, handles and playlists; anything else is refused", () => {
  assert.deepEqual(parseSourceUrl(`https://www.youtube.com/channel/${CH}`), { kind: "channel", id: CH });
  assert.equal(parseSourceUrl("https://youtube.com/@stationnine/videos").page, "https://www.youtube.com/@stationnine");
  assert.deepEqual(parseSourceUrl("https://www.youtube.com/playlist?list=PLabcdefghijk123"), { kind: "playlist", id: "PLabcdefghijk123" });
  assert.throws(() => parseSourceUrl("https://evil.example/@x"), /youtube\.com/);
  assert.throws(() => parseSourceUrl("https://www.youtube.com/watch?v=abcdefghijk"), /isn't a channel/);
});

test("feed: newest first, entities decoded", () => {
  const f = parseFeed(feed(["aaaaaaaaaaa", "bbbbbbbbbbb"]));
  assert.equal(f.title, "Station & Nine");
  assert.deepEqual(f.videos.map((v) => v.videoId), ["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  assert.equal(f.videos[0].title, 'Episode 0 "live"');
});

test("slots keep the chosen time of day and never go back in time", () => {
  const anchor = Date.UTC(2026, 11, 1, 18);
  const after = Date.UTC(2026, 11, 10, 19);
  const s = nextSlots({ anchor, everyHours: 24, after, count: 3 });
  assert.deepEqual(s.map((t) => new Date(t).toISOString()), ["2026-12-11T18:00:00.000Z", "2026-12-12T18:00:00.000Z", "2026-12-13T18:00:00.000Z"]);
  const ap = { mode: "clips", post: { anchor, everyHours: 24, perVideo: 2 }, lastSlotAt: Date.UTC(2026, 11, 12, 18) };
  const posts = postsFor(ap, { clips: [{ id: "clip_01", score: 0.2 }, { id: "clip_02", score: 0.9 }, { id: "clip_03", status: "failed", score: 1 }] }, after);
  assert.deepEqual(posts.map((p) => p.clipId), ["clip_02", "clip_01"]);
  assert.equal(new Date(posts[0].scheduleAt).toISOString(), "2026-12-13T18:00:00.000Z", "after the last post already planned");
});

test("a run: only new uploads, one video at a time, posts once it's done, pauses when out of credits", async () => {
  let ids = ["aaaaaaaaaaa"];
  const fetchText = async (url) => {
    if (url.includes("feeds/videos.xml")) return feed(ids);
    return `<html>"externalId":"${CH}"</html>`;
  };
  const aps = new Autopilots({ fetchText });
  const user = { id: "u_1", credits: 100 };
  const ap = await aps.create(user, {
    url: "https://www.youtube.com/@stationnine", rights: true, accountIds: ["yt_1"], everyHours: 24,
    anchor: Date.UTC(2026, 11, 1, 18), perVideo: 2, maxPerDay: 4,
  }, { accountOk: () => true });
  assert.equal(ap.source.id, CH);
  assert.equal(ap.runs.length, 0, "videos already on the channel are not made");

  const projects = new Map();
  const scheduled = [];
  let credits = true;
  const deps = {
    loadUser: async () => user,
    startProject: async (_u, _ap, run) => {
      if (!credits) throw Object.assign(new Error("Not enough credits"), { status: 402 });
      const id = `p_${run.videoId}`;
      projects.set(id, { id, status: "running", clips: [] });
      return { id };
    },
    getProject: (id) => projects.get(id) || null,
    schedule: async (_u, _ap, p, posts) => { scheduled.push([p.id, posts.length]); return posts.length; },
  };
  const t0 = Date.now();
  ids = ["ccccccccccc", "bbbbbbbbbbb", "aaaaaaaaaaa"];
  await aps.tick(deps, t0 + 21 * 60_000);
  let runs = aps.get(ap.id, "u_1").runs;
  assert.deepEqual(runs.map((r) => [r.videoId, r.status]), [["ccccccccccc", "waiting"], ["bbbbbbbbbbb", "making"]], "oldest new video first, one at a time");

  projects.get("p_bbbbbbbbbbb").status = "done";
  projects.get("p_bbbbbbbbbbb").clips = [{ id: "clip_01", score: 1 }, { id: "clip_02", score: 0.5 }];
  await aps.tick(deps, t0 + 22 * 60_000);
  runs = aps.get(ap.id, "u_1").runs;
  assert.deepEqual(scheduled, [["p_bbbbbbbbbbb", 2]]);
  assert.equal(runs.find((r) => r.videoId === "bbbbbbbbbbb").status, "scheduled");
  assert.equal(runs.find((r) => r.videoId === "ccccccccccc").status, "making");

  projects.get("p_ccccccccccc").status = "done";
  ids = ["ddddddddddd", ...ids];
  credits = false;
  await aps.tick(deps, t0 + 45 * 60_000);
  const after = aps.get(ap.id, "u_1");
  assert.equal(after.runs.find((r) => r.videoId === "ddddddddddd").status, "failed");
  assert.equal(after.status, "paused");
  assert.match(after.lastError, /credits/);
});

test("autopilot needs the rights box and refuses a second one on the same channel", async () => {
  const aps = new Autopilots({ fetchText: async () => feed([]) });
  const body = { url: `https://www.youtube.com/channel/${CH}`, accountIds: ["yt_1"], everyHours: 24, anchor: Date.now() };
  await assert.rejects(aps.create({ id: "u_2" }, body, { accountOk: () => true }), /permission/);
  await aps.create({ id: "u_2" }, { ...body, rights: true }, { accountOk: () => true });
  await assert.rejects(aps.create({ id: "u_2" }, { ...body, rights: true }, { accountOk: () => true }), /already/);
});
