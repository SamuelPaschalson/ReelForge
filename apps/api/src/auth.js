// Accounts, sessions, roles and plans.
//
// Security model
//  * passwords: scrypt with per-user salt (crypto.js), never logged or returned
//  * sessions: 256-bit random token in an HttpOnly, SameSite=Lax cookie; only
//    its SHA-256 is stored, so a leaked DB can't be replayed. Logout, password
//    change and suspension take effect immediately (unlike stateless JWTs).
//  * rate limits on signup/login (per IP and per email) against brute force
//  * CSRF: state-changing requests must come from an allowed Origin
//  * Google sign-in uses a one-time `state` bound to this browser
//
// Roles: superadmin (everything, incl. platform keys) · staff (manage users) ·
// user. Plans gate the transcription models (Flash/Pro/Max).
import crypto from "node:crypto";
import { requireHuman } from "./turnstile.js";

import { config } from "./config.js";
import { q, qOne, dbEnabled, transaction } from "./db.js";
import { creditBreakdown } from "./credits.js";
import { getSetting } from "./settings.js";
import { hashPassword, randomToken, sha256, verifyDummy, verifyPassword } from "./crypto.js";
import { userAiConfig } from "./user-ai.js";

export const SESSION_COOKIE = "rf_session";
export const GUEST_COOKIE = "rf_guest";
const GUEST_TTL_MS = 24 * 60 * 60 * 1000; // guest projects (and their videos) are kept for 24 hours
const STATE_COOKIE = "rf_oauth_state";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DESKTOP_ACCESS_MS = 15 * 60 * 1000;
const DESKTOP_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_EVERY_MS = 60 * 60 * 1000;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;

export const ROLES = ["superadmin", "staff", "user"];
export const PLANS = {
  free:    { label: "Free",    models: ["base"],                              credits: 50,   desktopCredits: 100 },
  creator: { label: "Creator", models: ["base", "small"],                     credits: 1000, desktopCredits: 2000 },
  pro:     { label: "Pro",     models: ["base", "small", "large-v3-turbo"],   credits: 2000, desktopCredits: 4000 },
};
// Which plan brand-new accounts start on. Admin-configurable (Settings →
// DEFAULT_SIGNUP_PLAN); defaults to free. Paid upgrades and admin edits change
// it afterwards — signing up never grants a paid plan unless an admin sets this.
export function signupPlan() {
  const p = String(getSetting("DEFAULT_SIGNUP_PLAN") || "free").trim().toLowerCase();
  return PLANS[p] ? p : "free";
}
export const allowedModels = (plan) => (PLANS[plan] || PLANS.free).models;
export function clampModel(model, plan) {
  const allowed = allowedModels(plan);
  return allowed.includes(model) ? model : allowed[allowed.length - 1];
}

export class AuthError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------- helpers
export function parseCookies(header = "") {
  const out = {};
  for (const part of String(header).split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { out[k] = part.slice(i + 1).trim(); }
  }
  return out;
}

export const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

export function validatePassword(p, email = "") {
  if (p.length < 8) throw new AuthError(400, "Use at least 8 characters for your password.");
  if (p.length > 200) throw new AuthError(400, "That password is too long.");
  const lower = p.toLowerCase();
  if (lower === email || /^(.)\1+$/.test(p) || ["password", "password1", "12345678", "123456789", "qwertyui", "11111111"].includes(lower)) {
    throw new AuthError(400, "That password is too easy to guess. Try a longer phrase.");
  }
}

export function validateSignup({ name, email, password }) {
  const n = String(name || "").trim();
  const e = normalizeEmail(email);
  const p = String(password || "");
  if (n.length < 2 || n.length > 80) throw new AuthError(400, "Please enter your name (2-80 characters).");
  if (!EMAIL_RE.test(e)) throw new AuthError(400, "Please enter a valid email address.");
  validatePassword(p, e);
  return { name: n, email: e, password: p };
}

const secureCookie = () => config.webBaseUrl.startsWith("https://") || config.publicBaseUrl.startsWith("https://");

function cookie(name, value, maxAgeMs) {
  const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
  if (secureCookie()) parts.push("Secure");
  return parts.join("; ");
}

export const userView = (u) => u && ({
  id: u.id,
  name: u.name || u.email.split("@")[0],
  email: u.email,
  role: u.role,
  plan: u.plan,
  planLabel: (PLANS[u.plan] || PLANS.free).label,
  models: allowedModels(u.plan),
  status: u.status,
  credits: Number(u.credits ?? 0),
  desktopCredits: Number(u.desktop_credits ?? (PLANS[u.plan] || PLANS.free).desktopCredits),
  hasPassword: !!u.password_hash,
  googleLinked: !!u.google_id,
  createdAt: Number(u.created_at),
  lastLoginAt: u.last_login_at ? Number(u.last_login_at) : null,
});

// ---------------------------------------------------------------- rate limiting
// Fixed-window counters in memory. For several API instances, back this with
// Redis; callers only use hit()/reset().
export class Limiter {
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  hit(key) {
    const now = Date.now();
    let e = this.hits.get(key);
    if (!e || now - e.start > this.windowMs) e = { start: now, n: 0 };
    e.n += 1;
    this.hits.set(key, e);
    if (this.hits.size > 50_000) {
      for (const [k, v] of this.hits) if (now - v.start > this.windowMs) this.hits.delete(k);
    }
    if (e.n > this.max) {
      const mins = Math.max(1, Math.ceil((this.windowMs - (now - e.start)) / 60_000));
      throw new AuthError(429, `Too many attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
    }
  }

  reset(key) {
    this.hits.delete(key);
  }
}

export const limits = {
  loginIp: new Limiter(30, 15 * 60_000),
  loginEmail: new Limiter(8, 15 * 60_000),
  signupIp: new Limiter(10, 60 * 60_000),
};

// ---------------------------------------------------------------- CSRF
export function allowedOrigins() {
  const set = new Set(config.corsOrigins);
  for (const u of [config.publicBaseUrl, config.webBaseUrl]) {
    try { set.add(new URL(u).origin); } catch { /* ignore */ }
  }
  return set;
}

export function csrfGuard(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (process.env.DESKTOP_MODE === "1") {
    if (origin && origin !== `http://${config.host}:${config.port}`) return res.status(403).json({ error: "Request blocked: unexpected origin." });
    return next();
  }
  // Browsers always send Origin on cross-site POST/PUT/PATCH/DELETE.
  if (origin && !allowedOrigins().has(origin)) {
    return res.status(403).json({ error: "Request blocked: unexpected origin." });
  }
  next();
}

// What a personal access token may do: list, create and read its owner's projects and
// download their clips. Everything else (settings, keys, billing, channels, tokens) needs
// a signed-in browser session.
const TOKEN_ROUTES = [
  ["GET", /^\/projects$/], ["POST", /^\/projects$/], ["GET", /^\/projects\/[A-Za-z0-9_-]{6,32}$/],
  ["GET", /^\/projects\/[A-Za-z0-9_-]{6,32}\/clips\/clip_\d{1,3}\/(download|srt|thumb)$/], ["GET", /^\/workspace$/],
];
export function tokenScope(req, res, next) {
  if (req.authVia !== "token") return next();
  if (TOKEN_ROUTES.some(([m, re]) => m === req.method && re.test(req.path))) return next();
  return res.status(403).json({ error: "Access tokens can only create and read projects. Use the RinDrow app for everything else." });
}

const newTokenId = () => `tk_${crypto.randomBytes(9).toString("base64url")}`;
export async function listTokens(userId) {
  const rows = await q(`SELECT id, name, hint, created_at, last_used_at FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC`, [userId]);
  return (rows || []).map((r) => ({ id: r.id, name: r.name, hint: r.hint, createdAt: Number(r.created_at), lastUsedAt: r.last_used_at ? Number(r.last_used_at) : null }));
}
export async function createToken(userId, name) {
  const label = String(name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60) || "AI assistant";
  const active = await listTokens(userId);
  if (active.length >= 10) throw new AuthError(400, "You have 10 access tokens. Revoke one first.");
  const token = `rd_${crypto.randomBytes(32).toString("base64url")}`;
  const id = newTokenId();
  await q(`INSERT INTO api_tokens (id, user_id, name, token_hash, hint, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [id, userId, label, sha256(token), token.slice(-4), Date.now()]);
  return { id, name: label, token };   // the only time the token is shown
}
export async function revokeToken(userId, id) {
  await q(`UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`, [Date.now(), String(id), userId]);
}

// ---------------------------------------------------------------- users
const newUserId = () => `u_${crypto.randomBytes(12).toString("base64url")}`;

async function roleForNewUser(email) {
  const seed = normalizeEmail(process.env.SUPERADMIN_EMAIL);
  if (seed) return normalizeEmail(email) === seed ? "superadmin" : "user";
  const count = await qOne(`SELECT COUNT(*) n FROM users`);
  return Number(count.n) === 0 ? "superadmin" : "user";
}

export async function createUser({ name, email, password, googleId = null }) {
  let v;
  if (googleId) {
    v = { name: String(name || "").trim().slice(0, 80) || null, email: normalizeEmail(email), password: null };
  } else {
    v = validateSignup({ name, email, password });
  }
  if (await qOne(`SELECT id FROM users WHERE email = ?`, [v.email])) {
    throw new AuthError(409, "An account with that email already exists. Try logging in.");
  }
  const now = Date.now();
  const id = newUserId();
  const waitlistLead = await qOne(`SELECT id FROM waitlist WHERE email = ?`, [v.email]);
  const plan = waitlistLead ? "creator" : signupPlan();
  const credits = PLANS[plan].credits;
  await q(
    `INSERT INTO users (id, email, name, password_hash, google_id, role, plan, credits, desktop_credits, created_at, updated_at, last_login_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, v.email, v.name, v.password ? hashPassword(v.password) : null, googleId, await roleForNewUser(v.email), plan, credits, PLANS[plan].desktopCredits, now, now, now],
  );
  if (waitlistLead) {
    await q(`UPDATE waitlist SET user_id = ?, bonus_granted_at = COALESCE(bonus_granted_at, ?), status = 'converted', updated_at = ? WHERE id = ?`, [id, now, now, waitlistLead.id]);
    await q(`INSERT INTO credit_transactions (user_id, amount, reason, balance_after, created_at) VALUES (?, ?, 'waitlist_bonus', ?, ?)`, [id, credits, credits, now]);
  }
  return qOne(`SELECT * FROM users WHERE id = ?`, [id]);
}

function assertActive(u) {
  if (u.status !== "active") throw new AuthError(403, "This account is suspended. Contact support.", "suspended");
}

export async function authenticate(email, password) {
  const u = await qOne(`SELECT * FROM users WHERE email = ?`, [normalizeEmail(email)]);
  if (!u) {
    verifyDummy(password); // equalize timing: no account enumeration
    throw new AuthError(401, "Wrong email or password.");
  }
  if (!u.password_hash) {
    verifyDummy(password);
    throw new AuthError(401, "This account signs in with Google. Use \"Continue with Google\".");
  }
  if (!verifyPassword(password, u.password_hash)) throw new AuthError(401, "Wrong email or password.");
  assertActive(u);
  await q(`UPDATE users SET last_login_at = ? WHERE id = ?`, [Date.now(), u.id]);
  return u;
}

// ---------------------------------------------------------------- sessions
export async function startSession(res, user, req) {
  const token = randomToken(32);
  const now = Date.now();
  await q(
    `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at, user_agent, ip) VALUES (?,?,?,?,?,?,?)`,
    [sha256(token), user.id, now, now + SESSION_TTL_MS, now, (req.get("user-agent") || "").slice(0, 255), (req.ip || "").slice(0, 64)],
  );
  res.append("Set-Cookie", cookie(SESSION_COOKIE, token, SESSION_TTL_MS));
}

export async function endSession(req, res) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) await q(`DELETE FROM sessions WHERE token_hash = ?`, [sha256(token)]);
  res.append("Set-Cookie", cookie(SESSION_COOKIE, "", 0));
}

export const endAllSessions = (userId) => q(`DELETE FROM sessions WHERE user_id = ?`, [userId]);

// Resolve the session cookie into req.user (or null). Never throws.
let desktopLocalUser = null;
export function setDesktopLocalUser(user) {
  desktopLocalUser = user ? { ...user, role: "user" } : null;
}

export async function loadUser(req, res, next) {
  req.user = null;
  if (process.env.DESKTOP_MODE === "1") {
    req.user = desktopLocalUser;
    return next();
  }
  try {
    const bearer = /^Bearer\s+([A-Za-z0-9_-]{32,128})$/i.exec(req.get("authorization") || "")?.[1];
    if (bearer && bearer.startsWith("rd_")) {
      // Personal access token: limited to reading and creating projects (see tokenScope).
      const row = await qOne(
        `SELECT t.id AS token_id, t.last_used_at, u.* FROM api_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND t.revoked_at IS NULL`, [sha256(bearer)]);
      if (row && row.status === "active") {
        req.user = row;
        req.authVia = "token";
        if (Date.now() - Number(row.last_used_at || 0) > 60_000) {
          q(`UPDATE api_tokens SET last_used_at = ? WHERE id = ?`, [Date.now(), row.token_id]).catch(() => {});
        }
      }
      return next();
    }
    if (bearer) {
      const row = await qOne(
        `SELECT t.token_hash, t.expires_at, t.family_id, u.* FROM desktop_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND t.kind = 'access' AND t.revoked_at IS NULL`,
        [sha256(bearer)],
      );
      if (row && Number(row.expires_at) > Date.now() && row.status === "active") req.user = row;
      else if (row) q(`UPDATE desktop_tokens SET revoked_at = ? WHERE family_id = ?`, [Date.now(), row.family_id]).catch(() => {});
    }
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!req.user && token && token.length >= 32) {
      const row = await qOne(
        `SELECT s.token_hash, s.expires_at, s.last_seen_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ?`,
        [sha256(token)],
      );
      const now = Date.now();
      if (row && Number(row.expires_at) > now && row.status === "active") {
        req.user = row;
        if (now - Number(row.last_seen_at) > TOUCH_EVERY_MS) {
          q(`UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?`,
            [now, now + SESSION_TTL_MS, row.token_hash]).catch(() => {});
          res.append("Set-Cookie", cookie(SESSION_COOKIE, token, SESSION_TTL_MS));
        }
      } else if (row && Number(row.expires_at) <= now) {
        q(`DELETE FROM sessions WHERE token_hash = ?`, [row.token_hash]).catch(() => {});
      }
    }
  } catch (e) {
    console.warn(`[auth] session lookup failed: ${e.message}`);
  }
  next();
}

// ---------------------------------------------------------------- guests
// Visitors can try RinDrow before signing up. A guest is an anonymous,
// HttpOnly cookie token; projects they create are owned by "guest_<hash>" and
// move into their account the moment they sign up or log in.
export const guestIdFor = (token) => `guest_${sha256(token).slice(0, 24)}`;
export const isGuestId = (id) => typeof id === "string" && id.startsWith("guest_");
export const GUEST_TTL = GUEST_TTL_MS;

export function readGuest(req) {
  const token = parseCookies(req.headers.cookie)[GUEST_COOKIE];
  return token && /^[A-Za-z0-9_-]{32,64}$/.test(token) ? guestIdFor(token) : null;
}

// Return the request's guest id, issuing a guest cookie if there isn't one.
export function ensureGuest(req, res) {
  const existing = readGuest(req);
  if (existing) return existing;
  const token = randomToken(32);
  res.append("Set-Cookie", cookie(GUEST_COOKIE, token, GUEST_TTL_MS));
  req.guestId = guestIdFor(token);
  return req.guestId;
}

export const clearGuestCookie = (res) => res.append("Set-Cookie", cookie(GUEST_COOKIE, "", 0));

// Anyone who can own projects: a signed-in user, or a guest (cookie).
export function actorMiddleware(req, _res, next) {
  if (process.env.DESKTOP_MODE === "1") {
    req.guestId = null;
    req.actorId = req.user?.id || null;
    return next();
  }
  req.guestId = req.user ? null : readGuest(req);
  req.actorId = req.user?.id || req.guestId || null;
  next();
}

export function requireUser(req, res, next) {
  if (req.user) return next();
  res.status(401).json({ error: "Create a free account (or log in) to do that.", code: "auth_required" });
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: "Please log in.", code: "auth_required" });
  if (!roles.includes(req.user.role)) return res.status(403).json({ error: "You don't have access to this." });
  next();
};
const isStaff = (user) => user?.role === "superadmin" || user?.role === "staff";

export async function purgeExpiredSessions() {
  await q(`DELETE FROM sessions WHERE expires_at < ?`, [Date.now()]).catch(() => {});
}

// ---------------------------------------------------------------- Google sign-in
export const googleConfigured = () => !!(config.google.clientId && config.google.clientSecret);
const googleRedirect = () => `${config.webBaseUrl}/api/auth/google/callback`;

// ---------------------------------------------------------------- routes
// ---------------------------------------------------------------- admin entrance
// The admin portal lives at a secret, configurable path (ADMIN_PATH). Checking
// a guess is constant-time and rate-limited so the path can't be enumerated.
export function isAdminPath(guess) {
  const a = Buffer.from(String(guess || ""));
  const b = Buffer.from(config.adminPath);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const adminLimits = {
  gateIp: new Limiter(40, 15 * 60_000),
  loginIp: new Limiter(15, 15 * 60_000),
  loginEmail: new Limiter(5, 15 * 60_000),
};

export function mountAuthRoutes(app, { wrap, onUserCreated, onUserDeleted, onSignedIn }) {
  // Is this the admin entrance? (404 unless it is: nothing to learn otherwise.)
  app.get("/api/admin-gate", (req, res) => {
    try {
      adminLimits.gateIp.hit(`gate:${req.ip}`);
    } catch (e) {
      return res.status(429).json({ ok: false, error: e.message });
    }
    if (!isAdminPath(req.query.path)) return res.status(404).json({ ok: false });
    res.json({ ok: true });
  });

  // Staff-only sign-in, reachable only through the secret entrance. A correct
  // password for a NON-staff account gets the same generic error.
  app.post("/api/auth/admin-login", wrap(async (req, res) => {
    const { email, password, path } = req.body || {};
    adminLimits.loginIp.hit(`alogin:${req.ip}`);
    if (!isAdminPath(path)) throw new AuthError(404, "Not found");
    adminLimits.loginEmail.hit(`alogin:${normalizeEmail(email)}`);
    let user;
    try {
      user = await authenticate(email, password);
    } catch (e) {
      if (e.code === "suspended") throw e;
      throw new AuthError(401, "Wrong email or password.");
    }
    if (user.role !== "superadmin" && user.role !== "staff") throw new AuthError(401, "Wrong email or password.");
    adminLimits.loginEmail.reset(`alogin:${normalizeEmail(email)}`);
    await startSession(res, user, req);
    console.log(`[auth] admin sign-in: ${user.email} (${user.role}) from ${req.ip}`);
    res.json({ user: userView(user) });
  }));

  // After any successful sign-in: hand the guest's projects to the account.
  const signedIn = async (user, req, res) => {
    const guestId = readGuest(req);
    if (guestId) {
      await onSignedIn?.(user, guestId);
      clearGuestCookie(res);
    }
  };

  app.get("/api/auth/config", (_req, res) => {
    res.json({ google: googleConfigured(), plans: PLANS });
  });

  const issueDesktopTokens = async (userId, familyId = randomToken(16)) => {
    const accessToken = randomToken(32);
    const refreshToken = randomToken(32);
    const now = Date.now();
    await q(`INSERT INTO desktop_tokens (token_hash,user_id,family_id,kind,expires_at,created_at) VALUES (?,?,?,?,?,?),(?,?,?,?,?,?)`, [
      sha256(accessToken), userId, familyId, "access", now + DESKTOP_ACCESS_MS, now,
      sha256(refreshToken), userId, familyId, "refresh", now + DESKTOP_REFRESH_MS, now,
    ]);
    return { accessToken, refreshToken, expiresIn: DESKTOP_ACCESS_MS / 1000 };
  };

  app.post("/api/desktop/authorize", requireUser, wrap(async (req, res) => {
    const { challenge, state } = req.body || {};
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge || "") || !/^[A-Za-z0-9_-]{32,128}$/.test(state || "")) {
      throw new AuthError(400, "The desktop sign-in request is invalid.");
    }
    const code = randomToken(32);
    const now = Date.now();
    await q(`INSERT INTO desktop_auth_codes (code_hash,user_id,challenge,state,expires_at,created_at) VALUES (?,?,?,?,?,?)`,
      [sha256(code), req.user.id, challenge, state, now + 5 * 60_000, now]);
    const callback = new URL("rindrow://auth/callback");
    callback.searchParams.set("code", code);
    callback.searchParams.set("state", state);
    res.json({ redirect: callback.toString() });
  }));

  app.post("/api/desktop/token", wrap(async (req, res) => {
    const { code, verifier, state } = req.body || {};
    if (typeof code !== "string" || typeof verifier !== "string" || typeof state !== "string" ||
        !/^[A-Za-z0-9_-]{43,128}$/.test(verifier)) throw new AuthError(400, "The desktop sign-in code is invalid.");
    const row = await qOne(`SELECT c.*, u.status FROM desktop_auth_codes c JOIN users u ON u.id = c.user_id WHERE c.code_hash = ?`, [sha256(code)]);
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    if (!row || row.used_at || Number(row.expires_at) <= Date.now() || row.status !== "active" || row.state !== state || row.challenge !== challenge) {
      throw new AuthError(401, "This sign-in link expired or was already used. Start again.");
    }
    const consumed = await q(`UPDATE desktop_auth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?`, [Date.now(), sha256(code), Date.now()]);
    if (!consumed.affectedRows) throw new AuthError(401, "This sign-in link was already used. Start again.");
    const user = await qOne(`SELECT * FROM users WHERE id = ? AND status = 'active'`, [row.user_id]);
    if (!user) throw new AuthError(401, "This account is unavailable.");
    res.json({ user: userView(user), ...(await issueDesktopTokens(user.id)) });
  }));

  app.post("/api/desktop/refresh", wrap(async (req, res) => {
    const raw = String(req.body?.refreshToken || "");
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(raw)) throw new AuthError(401, "Please sign in again.");
    const tokenHash = sha256(raw);
    const row = await qOne(`SELECT t.*, u.status FROM desktop_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.kind = 'refresh'`, [tokenHash]);
    if (!row || row.revoked_at || Number(row.expires_at) <= Date.now() || row.status !== "active") throw new AuthError(401, "Please sign in again.");
    const used = await q(`UPDATE desktop_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`, [Date.now(), tokenHash]);
    if (!used.affectedRows) throw new AuthError(401, "Please sign in again.");
    const user = await qOne(`SELECT * FROM users WHERE id = ? AND status = 'active'`, [row.user_id]);
    if (!user) throw new AuthError(401, "This account is unavailable.");
    res.json({ user: userView(user), ...(await issueDesktopTokens(user.id, row.family_id)) });
  }));

  app.post("/api/desktop/revoke", wrap(async (req, res) => {
    const raw = String(req.body?.refreshToken || "");
    if (/^[A-Za-z0-9_-]{32,128}$/.test(raw)) {
      const row = await qOne(`SELECT family_id FROM desktop_tokens WHERE token_hash = ? AND kind = 'refresh'`, [sha256(raw)]);
      if (row) await q(`UPDATE desktop_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL`, [Date.now(), row.family_id]);
    }
    res.json({ ok: true });
  }));

  app.get("/api/desktop/me", requireUser, (req, res) => res.json({ user: userView(req.user) }));
  app.get("/api/desktop/ai-config", requireUser, wrap(async (req, res) => {
    if (process.env.DESKTOP_MODE === "1") throw new AuthError(404, "Not found.");
    const { preferred, keys } = await userAiConfig(req.user.id);
    res.set("Cache-Control", "no-store").json({ preferred, keys });
  }));

  app.post("/api/desktop/jobs/reserve", requireUser, wrap(async (req, res) => {
    const projectId = String(req.body?.projectId || "");
    const requestId = String(req.body?.requestId || "");
    const seconds = Number(req.body?.seconds);
    const model = String(req.body?.model || "base");
    const overlays = req.body?.overlays === true;
    if (!/^[A-Za-z0-9_-]{12,32}$/.test(projectId) || !/^[A-Za-z0-9_.:-]{16,64}$/.test(requestId) || !Number.isFinite(seconds) || seconds < 0 || seconds > 12 * 3600) {
      throw new AuthError(400, "This desktop processing request is invalid.");
    }
    if (!allowedModels(req.user.plan).includes(model)) throw new AuthError(403, "Your current plan doesn't include this transcription model.");
    if (overlays && req.user.plan !== "pro" && !isStaff(req.user)) throw new AuthError(402, "Brand overlays are part of the Pro plan.");
    const cost = creditBreakdown({ durationSec: seconds }).total;
    const ticket = await transaction(async (conn) => {
      const [old] = await conn.execute(`SELECT id,reserved_credits,status FROM desktop_job_tickets WHERE user_id=? AND request_id=? FOR UPDATE`, [req.user.id, requestId]);
      if (old[0]) return old[0];
      const [users] = await conn.execute(`SELECT desktop_credits FROM users WHERE id=? AND status='active' FOR UPDATE`, [req.user.id]);
      const balance = Number(users[0]?.desktop_credits ?? 0);
      if (balance < cost) throw new AuthError(402, `This job needs ${cost} desktop credits; your balance is ${balance}.`);
      const id = randomToken(24);
      const now = Date.now();
      const next = balance - cost;
      await conn.execute(`UPDATE users SET desktop_credits=?,updated_at=? WHERE id=?`, [next, now, req.user.id]);
      await conn.execute(`INSERT INTO desktop_job_tickets (id,user_id,project_id,request_id,model,overlays,reserved_credits,status,expires_at,created_at) VALUES (?,?,?,?,?,?,?,'reserved',?,?)`,
        [id, req.user.id, projectId, requestId, model, overlays ? 1 : 0, cost, now + 6 * 60 * 60_000, now]);
      await conn.execute(`INSERT INTO desktop_credit_transactions (user_id,ticket_id,amount,reason,balance_after,created_at) VALUES (?,?,?,'reserve',?,?)`,
        [req.user.id, id, -cost, next, now]);
      return { id, reserved_credits: cost, model, overlays, status: "reserved", balance: next };
    });
    res.status(201).json({ ticketId: ticket.id, reservedCredits: Number(ticket.reserved_credits), balance: ticket.balance ?? req.user.desktop_credits });
  }));

  app.post("/api/desktop/jobs/:ticketId/start", requireUser, wrap(async (req, res) => {
    const { ticketId } = req.params;
    if (!/^[A-Za-z0-9_-]{32}$/.test(ticketId)) throw new AuthError(400, "This desktop job ticket is invalid.");
    const now = Date.now();
    const result = await transaction(async (conn) => {
      const [rows] = await conn.execute(`SELECT status,expires_at FROM desktop_job_tickets WHERE id=? AND user_id=? FOR UPDATE`, [ticketId, req.user.id]);
      const ticket = rows[0];
      if (!ticket) throw new AuthError(404, "Desktop job ticket not found.");
      if (ticket.status === "started") return { status: "started" };
      if (ticket.status !== "reserved" || Number(ticket.expires_at) <= now) throw new AuthError(409, "This desktop job ticket has expired. Start the job again.");
      await conn.execute(`UPDATE desktop_job_tickets SET status='started',started_at=? WHERE id=? AND status='reserved'`, [now, ticketId]);
      return { status: "started" };
    });
    res.json(result);
  }));

  app.post("/api/desktop/jobs/:ticketId/settle", requireUser, wrap(async (req, res) => {
    const { ticketId } = req.params;
    const actualSeconds = Number(req.body?.actualSeconds);
    const success = req.body?.success === true;
    if (!/^[A-Za-z0-9_-]{32}$/.test(ticketId) || !Number.isFinite(actualSeconds) || actualSeconds < 0 || actualSeconds > 12 * 3600) {
      throw new AuthError(400, "This desktop job ticket is invalid.");
    }
    const result = await transaction(async (conn) => {
      const [rows] = await conn.execute(`SELECT * FROM desktop_job_tickets WHERE id=? AND user_id=? FOR UPDATE`, [ticketId, req.user.id]);
      const t = rows[0];
      if (!t) throw new AuthError(404, "Desktop job ticket not found.");
      if (["settled", "released"].includes(t.status)) return { balance: Number(req.user.desktop_credits), status: t.status };
      if (success && t.status !== "started") throw new AuthError(409, "The desktop job was not started with this ticket.");
      // Once compute starts, a failed/canceled render still consumes its
      // reservation. Only tickets canceled before start are refunded.
      const billed = t.status === "started" ? (success ? creditBreakdown({ durationSec: actualSeconds }).total : Number(t.reserved_credits)) : 0;
      const [users] = await conn.execute(`SELECT desktop_credits FROM users WHERE id=? FOR UPDATE`, [req.user.id]);
      const balance = Number(users[0]?.desktop_credits ?? 0);
      const adjustment = Number(t.reserved_credits) - billed;
      const refund = Math.max(0, adjustment);
      const extra = Math.max(0, -adjustment);
      const chargedExtra = Math.min(extra, balance);
      const next = balance + refund - chargedExtra;
      const now = Date.now();
      await conn.execute(`UPDATE users SET desktop_credits=?,updated_at=? WHERE id=?`, [next, now, req.user.id]);
      const finalStatus = t.status === "reserved" ? "released" : "settled";
      await conn.execute(`UPDATE desktop_job_tickets SET status=?,billed_credits=?,settled_at=? WHERE id=? AND status IN ('reserved','started')`, [finalStatus, billed, now, ticketId]);
      if (refund || chargedExtra) await conn.execute(`INSERT INTO desktop_credit_transactions (user_id,ticket_id,amount,reason,balance_after,created_at) VALUES (?,?,?,?,?,?)`,
        [req.user.id, ticketId, refund - chargedExtra, finalStatus === "released" ? "release" : success ? "settlement_adjustment" : "failed_job", next, now]);
      return { balance: next, status: finalStatus, billedCredits: Math.min(billed, Number(t.reserved_credits) + balance) };
    });
    res.json(result);
  }));

  app.post("/api/auth/signup", wrap(async (req, res) => {
    await requireHuman(req);
    limits.signupIp.hit(`signup:${req.ip}`);
    const user = await createUser(req.body || {});
    await onUserCreated?.(user, req);
    await startSession(res, user, req);
    await signedIn(user, req, res);
    res.status(201).json({ user: userView(user) });
  }));

  app.post("/api/auth/login", wrap(async (req, res) => {
    const { email, password } = req.body || {};
    limits.loginIp.hit(`login:${req.ip}`);
    limits.loginEmail.hit(`login:${normalizeEmail(email)}`);
    const user = await authenticate(email, password);
    limits.loginEmail.reset(`login:${normalizeEmail(email)}`);
    await startSession(res, user, req);
    await signedIn(user, req, res);
    res.json({ user: userView(user) });
  }));

  app.post("/api/auth/logout", wrap(async (req, res) => {
    await endSession(req, res);
    res.json({ ok: true });
  }));

  app.get("/api/auth/me", (req, res) => {
    res.json({ user: req.user ? userView(req.user) : null, google: googleConfigured() });
  });

  app.patch("/api/auth/me", requireUser, wrap(async (req, res) => {
    const name = String(req.body?.name || "").trim();
    if (name.length < 2 || name.length > 80) throw new AuthError(400, "Please enter your name (2-80 characters).");
    await q(`UPDATE users SET name = ?, updated_at = ? WHERE id = ?`, [name, Date.now(), req.user.id]);
    res.json({ user: userView({ ...req.user, name }) });
  }));

  // Change (or, for Google-only accounts, set) the password. Signs out other devices.
  app.post("/api/auth/password", requireUser, wrap(async (req, res) => {
    const { current, next } = req.body || {};
    if (req.user.password_hash && !verifyPassword(current, req.user.password_hash)) {
      throw new AuthError(400, "Your current password is incorrect.");
    }
    validatePassword(String(next || ""), req.user.email);
    await q(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, [hashPassword(next), Date.now(), req.user.id]);
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    await q(`DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?`, [req.user.id, sha256(token || "")]);
    res.json({ ok: true });
  }));

  app.post("/api/auth/logout-all", requireUser, wrap(async (req, res) => {
    await endAllSessions(req.user.id);
    res.append("Set-Cookie", cookie(SESSION_COOKIE, "", 0));
    res.json({ ok: true });
  }));

  // Permanent account deletion. Confirm with the password (or the email for
  // Google-only accounts). Removes projects, clips, connections, posts, sessions.
  app.delete("/api/auth/me", requireUser, wrap(async (req, res) => {
    const { password, email } = req.body || {};
    const ok = req.user.password_hash
      ? verifyPassword(password, req.user.password_hash)
      : normalizeEmail(email) === req.user.email;
    if (!ok) throw new AuthError(400, req.user.password_hash ? "Password is incorrect." : "Type your email address to confirm.");
    if (req.user.role === "superadmin") {
      const n = await qOne(`SELECT COUNT(*) n FROM users WHERE role = 'superadmin'`);
      if (Number(n.n) <= 1) throw new AuthError(400, "You're the only super admin. Promote someone else first.");
    }
    await onUserDeleted?.(req.user);
    await q(`DELETE FROM users WHERE id = ?`, [req.user.id]); // cascades sessions, accounts, jobs
    res.append("Set-Cookie", cookie(SESSION_COOKIE, "", 0));
    res.json({ ok: true });
  }));

  // ---- Google sign-in (enabled when GOOGLE_CLIENT_ID/SECRET are set) ----
  app.get("/api/auth/google", (req, res) => {
    if (!googleConfigured()) return res.redirect(`${config.webBaseUrl}/#/login?error=${encodeURIComponent("Google sign-in isn't set up yet.")}`);
    const state = randomToken(24);
    const next = typeof req.query.next === "string" && req.query.next.startsWith("/") ? req.query.next : "/projects";
    res.append("Set-Cookie", cookie(STATE_COOKIE, `${state}|${encodeURIComponent(next)}`, 10 * 60_000));
    const params = new URLSearchParams({
      client_id: config.google.clientId,
      redirect_uri: googleRedirect(),
      response_type: "code",
      scope: "openid email profile",
      prompt: "select_account",
      state,
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  });

  app.get("/api/auth/google/callback", wrap(async (req, res) => {
    const fail = (msg) => res.redirect(`${config.webBaseUrl}/#/login?error=${encodeURIComponent(msg)}`);
    const [expected, nextEnc] = String(parseCookies(req.headers.cookie)[STATE_COOKIE] || "").split("|");
    res.append("Set-Cookie", cookie(STATE_COOKIE, "", 0));
    if (!expected || req.query.state !== expected) return fail("Sign-in expired. Please try again.");
    if (req.query.error || !req.query.code) return fail("Google sign-in was cancelled.");
    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: String(req.query.code), client_id: config.google.clientId, client_secret: config.google.clientSecret,
          redirect_uri: googleRedirect(), grant_type: "authorization_code",
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const tokens = await tokenRes.json();
      if (!tokens.access_token) throw new Error("token exchange failed");
      const profile = await (await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(15_000),
      })).json(); // { sub, email, email_verified, name }
      if (!profile.email || profile.email_verified === false) throw new Error("Google didn't return a verified email");

      let user = (await qOne(`SELECT * FROM users WHERE google_id = ?`, [profile.sub]))
        || (await qOne(`SELECT * FROM users WHERE email = ?`, [normalizeEmail(profile.email)]));
      if (user && !user.google_id) {
        await q(`UPDATE users SET google_id = ?, updated_at = ? WHERE id = ?`, [profile.sub, Date.now(), user.id]);
      }
      if (!user) {
        user = await createUser({ name: profile.name, email: profile.email, googleId: profile.sub });
        await onUserCreated?.(user, req);
      }
      assertActive(user);
      await q(`UPDATE users SET last_login_at = ? WHERE id = ?`, [Date.now(), user.id]);
      await startSession(res, user, req);
      await signedIn(user, req, res);
      res.redirect(`${config.webBaseUrl}/#${decodeURIComponent(nextEnc || "/projects")}`);
    } catch (e) {
      console.warn(`[auth] google sign-in failed: ${e.message}`);
      fail(e.code === "suspended" ? e.message : "Google sign-in failed. Please try again.");
    }
  }));
}
