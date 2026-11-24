// Unit tests: run with `npm test` (node:test, no extra dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Isolate all on-disk state in a temp dir BEFORE importing modules that touch it.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "reelforge-test-"));
process.env.REELFORGE_DATA_DIR = TMP;

const { isPrivateIp, validatePublicUrl, isValidProjectId } = await import("../src/security.js");
const { parseLine, overallPct, friendly } = await import("../src/progress.js");
const { IdempotencyStore, IdempotencyConflict } = await import("../src/idempotency.js");
const { encrypt, decrypt } = await import("../src/crypto.js");
const { chunkPlan } = await import("../src/publish/tiktok.js");
const { composeText } = await import("../src/publish/service.js");

test("private IP ranges are blocked, public allowed", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.5.4", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1"]) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "142.250.80.46", "2606:4700:4700::1111"]) assert.equal(isPrivateIp(ip), false, ip);
});

test("validatePublicUrl rejects SSRF targets and odd schemes", async () => {
  const lookup = async (host) => (host === "evil.example" ? [{ address: "169.254.169.254" }] : [{ address: "93.184.216.34" }]);
  await assert.rejects(validatePublicUrl("file:///etc/passwd", { lookup }), /http/);
  await assert.rejects(validatePublicUrl("http://localhost:3001/api", { lookup }), /local/);
  await assert.rejects(validatePublicUrl("http://127.0.0.1/", { lookup }), /private/);
  await assert.rejects(validatePublicUrl("http://evil.example/video", { lookup }), /private/);
  await assert.rejects(validatePublicUrl("https://user:pw@youtube.com/x", { lookup }), /credentials/);
  assert.equal(await validatePublicUrl("https://www.youtube.com/watch?v=abc", { lookup }), "https://www.youtube.com/watch?v=abc");
  assert.equal(await validatePublicUrl("http://127.0.0.1/", { lookup, allowPrivate: true }), "http://127.0.0.1/");
});

test("project ids are validated (no path traversal)", () => {
  assert.equal(isValidProjectId("abcDEF123_-x"), true);
  for (const bad of ["..", "../../etc", "a/b", "short", "abcDEF123_-x/..", ""]) assert.equal(isValidProjectId(bad), false, bad);
});

test("progress lines parse into stages and percentages", () => {
  const t = parseLine("[transcribe] progress 40%");
  assert.equal(t.stage, "transcribe");
  assert.equal(t.stagePct, 40);
  assert.equal(overallPct("transcribe", 40), 6 + Math.round(54 * 0.4));

  const r = parseLine("[render] 8 clips to render");
  assert.equal(r.totalClips, 8);
  const q = parseLine("[qa clip_03] OK (warn: static)");
  assert.deepEqual(q.clipDone, { clip: "clip_03", ok: true });
  assert.equal(friendly(q, { totalClips: 8 }), "Clip 3 of 8 ready");
  assert.equal(parseLine("[select:llm] scoring 36 diverse candidates").sub, "llm");
  assert.equal(parseLine("random ffmpeg noise"), null);
  assert.equal(overallPct("render", 100), 100);
});

test("idempotency: replay same request, reject key reuse with different body", () => {
  const store = new IdempotencyStore(TMP);
  const fp = IdempotencyStore.fingerprint("create", { a: 1 });
  assert.equal(store.lookup("create", "key-12345", fp), null);
  store.remember("create", "key-12345", fp, { id: "p1" });
  assert.deepEqual(store.lookup("create", "key-12345", fp), { id: "p1" });
  const other = IdempotencyStore.fingerprint("create", { a: 2 });
  assert.throws(() => store.lookup("create", "key-12345", other), IdempotencyConflict);
  // Survives a restart.
  const reloaded = new IdempotencyStore(TMP);
  assert.deepEqual(reloaded.lookup("create", "key-12345", fp), { id: "p1" });
});

test("tokens are encrypted at rest and round-trip", () => {
  const blob = encrypt({ access_token: "secret-abc" });
  assert.equal(blob.includes("secret-abc"), false);
  assert.deepEqual(decrypt(blob), { access_token: "secret-abc" });
  const tampered = blob.slice(0, -4) + (blob.endsWith("AAAA") ? "BBBB" : "AAAA");
  assert.throws(() => decrypt(tampered));
});

test("TikTok chunk plan follows the 5-64MB rules", () => {
  const MB = 1024 * 1024;
  assert.deepEqual(chunkPlan(30 * MB), { chunkSize: 30 * MB, total: 1 });
  const big = chunkPlan(95 * MB);
  assert.equal(big.chunkSize, 10 * MB);
  assert.equal(big.total, 9); // last chunk carries the 5MB remainder
});

test("per-platform caption composition", () => {
  const clip = { title: "Why creators quit", aspect: "9:16" };
  const yt = composeText("youtube", { title: "Why creators quit", description: "Lesson one.", hashtags: ["creator", "#growth"] }, clip);
  assert.equal(yt.title, "Why creators quit #Shorts");
  assert.match(yt.description, /#creator #growth/);
  const ig = composeText("instagram", { title: "T", description: "D", hashtags: ["a"] }, clip);
  assert.equal(ig.caption, "T\n\nD\n\n#a");
  const long = composeText("youtube", { title: "x".repeat(150) }, clip);
  assert.ok(long.title.length <= 100);
});

test("progress: split screen, reused clips, extra picks and translation read as plain English", () => {
  const ev = (l) => parseLine(l);
  assert.equal(friendly(ev("[reframe clip_02] split screen: 2 speakers for 12.0s of 30.0s"), { totalClips: 4 }),
    "Split screen for clip 2 of 4: two speakers");
  assert.equal(friendly(ev("[render clip_01] unchanged, reusing the finished clip"), { totalClips: 4 }), "Clip 1 of 4 already done");
  assert.equal(friendly(ev("[select] adding 5 extra pick(s) to reach the 8 you asked for"), {}), "Adding 5 extra picks, as you asked");
  assert.equal(friendly(ev("[translate] translating lines 1-60 of 80 into French"), {}), "Translating captions…");
  assert.equal(ev("[qa clip_01] OK (reused)").clipDone.ok, true);
});

test("engine errors read as plain language", async () => {
  const { friendlyError } = await import("../src/jobs.js");
  assert.match(friendlyError("Got: ConnectError: [Errno 11002] getaddrinfo failed"), /internet connection/);
  assert.match(friendlyError("[WinError 5] Access is denied: 'manifest.json.tmp'"), /busy/);
  assert.equal(friendlyError("Something specific"), "Something specific");
});
