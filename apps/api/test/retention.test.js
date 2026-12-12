// Storage retention: what gets deleted, when, and what is always kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "rindrow-ret-"));
process.env.REELFORGE_DATA_DIR = ROOT;
const { purge, retentionConfig, deadlines } = await import("../src/retention.js");

const H = 3600_000, D = 24 * H;
const PROJECTS = path.join(ROOT, "projects"), UPLOADS = path.join(ROOT, "uploads");
const put = (f, bytes = 10) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(bytes)); return f; };
const has = (f) => fs.existsSync(f);
const cfg = retentionConfig(() => null);

function project(id, { status = "done", finishedAt, upload = false } = {}) {
  const dir = path.join(PROJECTS, id);
  const files = {
    source: put(path.join(dir, "source.mp4"), 1000),
    audio: put(path.join(dir, "audio.wav"), 500),
    recapIn: put(path.join(dir, "recap", "recap.mp4"), 300),
    clip1: put(path.join(dir, "clips", "clip_01.mp4"), 200),
    clip2: put(path.join(dir, "clips", "clip_02.mp4"), 200),
    thumb: put(path.join(dir, "clips", "clip_01.jpg")),
    srt: put(path.join(dir, "clips", "clip_01.srt")),
    manifest: put(path.join(dir, "manifest.json")),
  };
  if (upload) files.upload = put(path.join(UPLOADS, `${id}.mkv`), 900);
  return { p: { id, status, finishedAt, createdAt: finishedAt - H, source: upload ? { kind: "upload", input: files.upload } : { kind: "url" } }, files };
}

test("defaults: source 2 days, videos 6 days, failures 1 day; never more than a week", () => {
  assert.equal(cfg.sourceMs, 48 * H);
  assert.equal(cfg.mediaMs, 6 * D);
  assert.equal(retentionConfig(() => "30").mediaMs, 7 * D, "capped at a week");
  assert.deepEqual(deadlines({ status: "running", createdAt: 1 }, cfg), { sourceAt: null, mediaAt: null });
  assert.equal(deadlines({ status: "error", finishedAt: 0 }, cfg).mediaAt, 24 * H);
});

test("the source goes after 2 days, finished videos after 6; small files always stay", () => {
  const t0 = Date.UTC(2026, 11, 1);
  const { p, files } = project("aaaaaaaaaaaa", { finishedAt: t0, upload: true });
  const marks = {};
  const run = (now) => purge({ projects: [p], now, cfg, mark: (id, patch) => Object.assign(marks, patch), projectsDir: PROJECTS, uploadsDir: UPLOADS, dataDir: ROOT });

  run(t0 + 47 * H);
  assert.ok(has(files.source) && has(files.upload) && has(files.clip1), "nothing yet");

  const r = run(t0 + 49 * H);
  assert.ok(!has(files.source) && !has(files.audio) && !has(files.recapIn) && !has(files.upload), "source side cleared");
  assert.ok(has(files.clip1) && has(files.clip2), "finished videos still downloadable");
  assert.equal(r.bytes, 1000 + 500 + 300 + 900);
  assert.ok(marks.sourcePurgedAt && !marks.mediaPurgedAt);

  run(t0 + 6 * D + H);
  assert.ok(!has(files.clip1) && !has(files.clip2));
  assert.ok(has(files.thumb) && has(files.srt) && has(files.manifest), "titles, captions and thumbnails stay");
  assert.ok(marks.mediaPurgedAt);
});

test("a clip waiting in a scheduled post is kept until it's posted", () => {
  const t0 = Date.UTC(2026, 11, 1);
  const { p, files } = project("bbbbbbbbbbbb", { finishedAt: t0 });
  const marks = {};
  purge({ projects: [p], now: t0 + 7 * D, cfg, pendingClips: () => new Set(["clip_02"]), mark: (id, x) => Object.assign(marks, x), projectsDir: PROJECTS, uploadsDir: UPLOADS, dataDir: ROOT });
  assert.ok(!has(files.clip1) && has(files.clip2));
  assert.equal(marks.mediaPurgedAt, undefined, "not marked done while one is still waiting");
  purge({ projects: [p], now: t0 + 8 * D, cfg, mark: (id, x) => Object.assign(marks, x), projectsDir: PROJECTS, uploadsDir: UPLOADS, dataDir: ROOT });
  assert.ok(!has(files.clip2) && marks.mediaPurgedAt);
});

test("running projects are never touched; stray uploads and scratch files go after a day", () => {
  const t0 = Date.now();
  const { p, files } = project("cccccccccccc", { status: "running", finishedAt: t0 - 30 * D });
  const stray = put(path.join(UPLOADS, "zzzzzzzzzzzz.mp4"), 50);
  const scratch = put(path.join(ROOT, "style-clone", "abc", "ref.mp4"), 50);
  const old = (t0 - 2 * D) / 1000;
  fs.utimesSync(stray, old, old);
  fs.utimesSync(scratch, old, old);
  const fresh = put(path.join(UPLOADS, "yyyyyyyyyyyy.mp4"), 50);
  purge({ projects: [p], now: t0, cfg, projectsDir: PROJECTS, uploadsDir: UPLOADS, dataDir: ROOT });
  assert.ok(has(files.source) && has(files.clip1), "a running project keeps everything");
  assert.ok(!has(stray) && !has(scratch) && !has(path.join(ROOT, "style-clone", "abc")));
  assert.ok(has(fresh), "an upload from minutes ago may be a project starting");
});

test("a language version never deletes the original's uploaded video", () => {
  const now = 100 * D;
  const orig = project("origDub0001", { finishedAt: now - H, upload: true }); // still within its 2 days
  const dub = { id: "dubbed00001", status: "done", finishedAt: now - 3 * D, createdAt: now - 3 * D - H,
    source: { kind: "upload", input: orig.files.upload, dubOf: "origDub0001" } };
  put(path.join(PROJECTS, dub.id, "recap", "narration.wav"), 100);
  purge({ projects: [orig.p, dub], now, cfg, projectsDir: PROJECTS, uploadsDir: UPLOADS, dataDir: ROOT });
  assert.ok(has(orig.files.upload), "the original's upload is kept");
  assert.ok(!has(path.join(PROJECTS, dub.id, "recap", "narration.wav")), "the version's own files still go");
});

test("RETENTION_ENABLED=false turns the clock off", () => {
  assert.equal(retentionConfig(() => null).enabled, true);
  assert.equal(retentionConfig((k) => (k === "RETENTION_ENABLED" ? "false" : null)).enabled, false);
});
