// Input validation + SSRF protection + optional bearer-token auth.
import dns from "node:dns/promises";
import net from "node:net";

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

// Tuned to what the app actually loads: self-hosted bundle + Google Fonts,
// https images (platform avatars), blob media (the clip player). No inline or
// external scripts are allowed, so an injected <script> can't run even if an
// XSS sink were ever introduced.
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "script-src 'self' https://challenges.cloudflare.com",   // Turnstile human check only
  "frame-src https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: https:",
  "media-src 'self' blob: https://storage.googleapis.com", // ElevenLabs voice previews
  "connect-src 'self'",
  "form-action 'self'",
].join("; ");

// Requests per IP per minute across /api: a person clicking around never gets near it; a
// script flooding or scraping the API gets 429s. Reads and writes have separate budgets.
// In memory, swept every window; capped so a flood of addresses can't grow it without end.
export function rateLimiter({ windowMs = 60_000, max = 900, writeMax = 150, now = Date.now, cap = 50_000 } = {}) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const t = now();
    for (const [k, v] of hits) if (t - v.start > windowMs) hits.delete(k);
  }, windowMs);
  sweep.unref?.();
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "?";
    const t = now();
    let h = hits.get(ip);
    if (!h || t - h.start > windowMs) {
      if (hits.size >= cap) hits.clear();
      h = { start: t, all: 0, write: 0 };
      hits.set(ip, h);
    }
    h.all += 1;
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) h.write += 1;
    if (h.all > max || h.write > writeMax) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((h.start + windowMs - t) / 1000))));
      return res.status(429).json({ error: "Too many requests. Wait a minute and try again." });
    }
    next();
  };
}

export function securityHeaders(_req, res, next) {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "no-referrer");
  res.set("X-Frame-Options", "SAMEORIGIN");
  res.set("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(), interest-cohort=()"); // camera/mic: recording reactions, our own pages only
  res.set("Content-Security-Policy", CSP);
  // HSTS only when the deployment is actually served over HTTPS (never on a
  // plain-HTTP localhost dev box, where it would wrongly pin the browser).
  if (config.webBaseUrl.startsWith("https://") || config.publicBaseUrl.startsWith("https://")) {
    res.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  next();
}
