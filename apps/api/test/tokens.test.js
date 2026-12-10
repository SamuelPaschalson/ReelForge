// Access-token scope and the MCP connector's protocol (no database, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

process.env.REELFORGE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "reelforge-tokens-"));
const { tokenScope } = await import("../src/auth.js");

function scope(method, p, via = "token") {
  let status = 200, passed = false;
  const res = { status(s) { status = s; return this; }, json() { return this; } };
  tokenScope({ method, path: p, authVia: via }, res, () => { passed = true; });
  return passed ? 200 : status;
}

test("access tokens can create and read projects and nothing else", () => {
  assert.equal(scope("GET", "/projects"), 200);
  assert.equal(scope("POST", "/projects"), 200);
  assert.equal(scope("GET", "/projects/abcDEF123456"), 200);
  assert.equal(scope("GET", "/projects/abcDEF123456/clips/clip_03/download"), 200);
  for (const [m, p] of [["DELETE", "/projects/abcDEF123456"], ["POST", "/projects/abcDEF123456/rerender"], ["PUT", "/account/ai-keys"],
    ["GET", "/account/ai-keys"], ["POST", "/account/tokens"], ["GET", "/billing"], ["POST", "/publish"], ["GET", "/admin/users"]]) {
    assert.equal(scope(m, p), 403, `${m} ${p}`);
  }
  assert.equal(scope("PUT", "/account/ai-keys", "session"), 200, "browser sessions are not limited");
});

test("the connector answers MCP initialize, lists its tools and reports a missing token", async () => {
  const child = spawn(process.execPath, [path.resolve("../mcp/rindrow-mcp.mjs")], { env: { PATH: process.env.PATH }, stdio: ["pipe", "pipe", "inherit"] });
  const lines = [];
  child.stdout.on("data", (d) => lines.push(...d.toString().trim().split("\n")));
  const sendMsg = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
  sendMsg({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  sendMsg({ jsonrpc: "2.0", method: "notifications/initialized" });
  sendMsg({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  sendMsg({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_projects", arguments: {} } });
  for (let i = 0; i < 50 && lines.length < 3; i++) await new Promise((r) => setTimeout(r, 50));
  child.kill();
  const [init, list, call] = lines.map((l) => JSON.parse(l));
  assert.equal(init.result.serverInfo.name, "rindrow");
  assert.deepEqual(list.result.tools.map((t) => t.name), ["make_clips", "list_projects", "get_project"]);
  assert.equal(call.result.isError, true);
  assert.match(call.result.content[0].text, /RINDROW_TOKEN/);
});
