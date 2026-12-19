import { test } from "node:test";
import assert from "node:assert/strict";
import { isoSeconds, laneQuery, rankVideos, getTrends, clearTrendsCache } from "../src/trends.js";

const H = 3600_000;
const NOW = Date.parse("2026-12-19T12:00:00Z");
const video = (id, views, hoursAgo, duration = "PT8M") => ({
  id,
  snippet: { title: `Video ${id}`, channelTitle: "Chan", publishedAt: new Date(NOW - hoursAgo * H).toISOString(), thumbnails: { medium: { url: `https://i.ytimg.com/${id}.jpg` } } },
  statistics: { viewCount: String(views) },
  contentDetails: { duration },
});

test("durations and lane search words", () => {
  assert.equal(isoSeconds("PT1H2M3S"), 3723);
  assert.equal(isoSeconds("PT45S"), 45);
  assert.equal(isoSeconds("bad"), 0);
  assert.equal(laneQuery("true crime", "cold cases, unsolved ,true crime"), "true crime|cold cases|unsolved");
  assert.equal(laneQuery("", ""), "");
});

test("ranked by views per hour, Shorts marked", () => {
  const rows = rankVideos([video("a", 1000, 100), video("b", 500, 1, "PT50S"), video("c", 0, 2)], NOW);
  assert.deepEqual(rows.map((r) => r.id), ["b", "a", "c"]);
  assert.equal(rows[0].short, true);
  assert.equal(rows[1].short, false);
  assert.equal(rows[0].perHour, 500);
});

test("a lane searches then reads numbers, and the answer is cached", async () => {
  clearTrendsCache();
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    const body = url.includes("/search?")
      ? { items: [{ id: { videoId: "a" } }, { id: { videoId: "b" } }] }
      : { items: [video("a", 900, 3), video("b", 100, 3)] };
    return { ok: true, json: async () => body };
  };
  const r = await getTrends({ lane: "chess", region: "GB" }, { key: "k" }, { fetchFn, now: NOW });
  assert.equal(r.items.length, 2);
  assert.match(calls[0], /search\?.*q=chess.*regionCode=GB/);
  assert.match(calls[1], /id=a%2Cb/);
  const again = await getTrends({ lane: "Chess", region: "GB" }, { key: "k" }, { fetchFn, now: NOW + H });
  assert.equal(again.cached, true);
  assert.equal(calls.length, 2);
});

test("no lane uses the most popular chart; no auth says what to set up; quota is explained", async () => {
  clearTrendsCache();
  let url = "";
  await getTrends({}, { token: "t" }, { fetchFn: async (u) => { url = u; return { ok: true, json: async () => ({ items: [] }) }; }, now: NOW });
  assert.match(url, /chart=mostPopular/);
  clearTrendsCache();
  await assert.rejects(getTrends({}, {}, { now: NOW }), /Connect a YouTube channel/);
  const quota = async () => ({ ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: "quotaExceeded" }] } }) });
  await assert.rejects(getTrends({ lane: "x" }, { key: "k" }, { fetchFn: quota, now: NOW }), /daily limit/);
});
