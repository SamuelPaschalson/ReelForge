#!/usr/bin/env node
// RinDrow connector for AI assistants (Model Context Protocol, stdio). No dependencies: Node 18+.
//
// Setup (Claude Desktop and other MCP clients): add a server that runs
//   node /path/to/rindrow-mcp.mjs
// with two environment variables:
//   RINDROW_URL    your RinDrow address, e.g. https://app.rindrow.com
//   RINDROW_TOKEN  an access token from RinDrow > Account settings > Access tokens
//
// The token can only list, create and read your projects. It can't change settings,
// keys, billing or channels, and you can revoke it any time in Account settings.
import { createInterface } from "node:readline";

const BASE = String(process.env.RINDROW_URL || "").replace(/\/+$/, "");
const TOKEN = String(process.env.RINDROW_TOKEN || "");
const VERSION = "1.0.0";

const TOOLS = [
  {
    name: "make_clips",
    description: "Start a RinDrow project from a video link (YouTube, TikTok, Vimeo, a direct file URL...). "
      + "kind 'clips' finds the best moments as vertical clips with captions; kind 'parts' splits the whole video into numbered parts. "
      + "Processing takes a few minutes: check it with get_project. Uses the user's RinDrow credits.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Link to the long video" },
        kind: { type: "string", enum: ["clips", "parts"], description: "clips (default) or parts" },
        count: { type: "integer", minimum: 1, maximum: 20, description: "How many clips (clips only, default 8)" },
        part_minutes: { type: "number", minimum: 0.5, maximum: 30, description: "Length of each part in minutes (parts only, default 5)" },
        format: { type: "string", enum: ["9:16", "4:5", "1:1", "16:9", "original"], description: "Default 9:16" },
        brief: { type: "string", description: "Optional: what kind of moments to look for, e.g. 'funny stories and money advice'" },
      },
      required: ["url"],
    },
  },
  {
    name: "list_projects",
    description: "The user's most recent RinDrow projects with their status.",
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50 } } },
  },
  {
    name: "get_project",
    description: "Status and finished clips of one RinDrow project: titles, lengths, scores, why each was picked, and links.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
];

async function api(path, { method = "GET", body } = {}) {
  if (!BASE || !TOKEN) throw new Error("Set RINDROW_URL and RINDROW_TOKEN in this connector's settings.");
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error("RinDrow didn't accept the token. Create a new one in Account settings > Access tokens.");
  if (!res.ok) throw new Error(data.error || `RinDrow answered ${res.status}`);
  return data;
}

const page = (id) => `${BASE}/#/p/${id}`;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

async function callTool(name, a = {}) {
  if (name === "make_clips") {
    const kind = a.kind === "parts" ? "parts" : "clips";
    const body = {
      url: String(a.url || ""), aspect: a.format || "9:16", mode: kind,
      ...(kind === "clips" ? { n: Math.min(20, Math.max(1, Number(a.count) || 8)) } : { partLen: Math.round(60 * (Number(a.part_minutes) || 5)) }),
      ...(a.brief ? { instruction: String(a.brief).slice(0, 500) } : {}),
    };
    const r = await api("/projects", { method: "POST", body });
    return `Started project ${r.id} (${kind}). It takes a few minutes. Check it with get_project, or open ${page(r.id)}`;
  }
  if (name === "list_projects") {
    const list = (await api("/projects")).slice(0, Math.min(50, Number(a.limit) || 10));
    if (!list.length) return "No projects yet.";
    return list.map((p) => `${p.id}  ${p.status}  ${p.name}  (${p.nClips} ${p.mode === "parts" ? "parts" : "clips"})`).join("\n");
  }
  if (name === "get_project") {
    const p = await api(`/projects/${encodeURIComponent(String(a.id || ""))}`);
    const head = [`${p.source?.title || p.source?.name || p.id}`, `Status: ${p.status}${p.progress != null ? ` (${p.progress}%)` : ""}${p.message ? `, ${p.message}` : ""}`];
    if (p.error) head.push(`Error: ${p.error}`);
    const clips = (p.clips || []).filter((c) => !c.status || c.status === "ready").map((c, i) =>
      `${i + 1}. ${c.title || c.id}  ${mmss(c.duration ?? Math.max(0, (c.end || 0) - (c.start || 0)))}${c.score != null ? `  score ${Math.round(c.score * 100)}` : ""}\n   ${c.reason || ""}\n   download: ${BASE}${c.downloadUrl}`);
    return [...head, clips.length ? `Clips:\n${clips.join("\n")}` : "No finished clips yet.", `Open in RinDrow: ${page(p.id)}`].join("\n");
  }
  throw new Error(`Unknown tool: ${name}`);
}

function send(msg) { process.stdout.write(`${JSON.stringify(msg)}\n`); }

async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return;                     // notifications need no answer
  try {
    if (method === "initialize") {
      return send({ jsonrpc: "2.0", id, result: {
        protocolVersion: params?.protocolVersion || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "rindrow", version: VERSION },
      } });
    }
    if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
    if (method === "tools/list") return send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    if (method === "tools/call") {
      try {
        const text = await callTool(params?.name, params?.arguments || {});
        return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
      } catch (e) {
        return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: e.message }], isError: true } });
      }
    }
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (e) {
    send({ jsonrpc: "2.0", id, error: { code: -32603, message: e.message } });
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }
  handle(msg);
});
