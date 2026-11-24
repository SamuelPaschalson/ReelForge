// Input validation + SSRF protection + optional bearer-token auth.
import dns from "node:dns/promises";
import net from "node:net";
import crypto from "node:crypto";

import { config } from "./config.js";

export const PROJECT_ID_RE = /^[A-Za-z0-9_-]{12}$/;
export const CLIP_ID_RE = /^clip_\d{2,3}$/;

export function isValidProjectId(id) {
  return typeof id === "string" && PROJECT_ID_RE.test(id);
}

// --- SSRF guard ------------------------------------------------------------
// The engine downloads whatever URL it is given (yt-dlp has a generic
// extractor). Without this, anyone who can reach the API could make the server
// fetch internal services (cloud metadata at 169.254.169.254, the router,
// localhost admin panels): a classic server-side request forgery.

function ipv4ToInt(ip) {
  return ip.split(".").reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

const V4_BLOCKS = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
].map(([base, bits]) => [ipv4ToInt(base), bits]);

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => (n >>> (32 - bits)) === (base >>> (32 - bits)));
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return (
      lower === "::" || lower === "::1" ||
      lower.startsWith("fc") || lower.startsWith("fd") ||           // unique local
      /^fe[89ab]/.test(lower) ||                                    // link-local
      lower.startsWith("ff")                                         // multicast
    );
  }
  return true; // not an IP we understand: refuse
}

export class UrlRejected extends Error {}

export async function validatePublicUrl(raw, { allowPrivate = config.allowPrivateUrls, lookup = dns.lookup } = {}) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new UrlRejected("That doesn't look like a valid link.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new UrlRejected("Only http(s) links are supported.");
  if (url.username || url.password) throw new UrlRejected("Links with embedded credentials are not allowed.");
  if (url.href.length > 2048) throw new UrlRejected("That link is too long.");
  if (allowPrivate) return url.href;

  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new UrlRejected("Links to local/internal hosts are not allowed.");
  }
  let addrs;
  try {
    addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new UrlRejected(`Couldn't resolve ${host}.`);
  }
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new UrlRejected("Links that resolve to private or internal addresses are not allowed.");
  }
  return url.href;
}

// --- auth ------------------------------------------------------------------
function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export function authMiddleware(req, res, next) {
  if (!config.apiToken) return next();
  if (req.path === "/api/health" || /^\/api\/auth\/[a-z]+\/callback$/.test(req.path)) return next();
  const header = req.get("authorization") || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : null;
  const token = bearer || req.query.token;
  if (token && safeEqual(token, config.apiToken)) return next();
  res.status(401).json({ error: "Unauthorized. Set the API token in the app settings." });
}

export function securityHeaders(_req, res, next) {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "no-referrer");
  res.set("X-Frame-Options", "SAMEORIGIN");
  next();
}
