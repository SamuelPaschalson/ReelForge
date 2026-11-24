// Authentication core: password hashing, JWT cookie sessions, auth middleware,
// and plan-based model gating. Works only when the DB is configured (accounts
// are persisted); middleware degrades to "anonymous" when it isn't.

import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getUserById } from "./db.js";

const JWT_SECRET = process.env.JWT_SECRET || "dev-insecure-secret-change-me";
const COOKIE = "rf_token";
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export const oauthConfigured = () =>
  !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export const hashPassword = (pw) => bcrypt.hash(pw, 10);
export const verifyPassword = (pw, hash) => (hash ? bcrypt.compare(pw, hash) : Promise.resolve(false));

export const signToken = (user) => jwt.sign({ uid: user.id }, JWT_SECRET, { expiresIn: "7d" });

export function setAuthCookie(res, token) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  });
}
export const clearAuthCookie = (res) => res.clearCookie(COOKIE);

function bearer(req) {
  const h = req.headers.authorization || "";
  return h.startsWith("Bearer ") ? h.slice(7) : null;
}

export async function userFromReq(req) {
  const token = req.cookies?.[COOKIE] || bearer(req);
  if (!token) return null;
  try {
    const { uid } = jwt.verify(token, JWT_SECRET);
    const u = await getUserById(uid);
    return u && u.status === "active" ? u : null;
  } catch {
    return null;
  }
}

// Attach req.user (or null) to every request.
export async function optionalAuth(req, _res, next) {
  req.user = await userFromReq(req);
  next();
}
export function authRequired(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Sign in required." });
  next();
}
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Sign in required." });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: "You don't have access to this." });
    next();
  };
}

// ---- Plan tiers -> allowed models (Flash < Pro < Max) -----------------------
const PLAN_MODELS = {
  free: ["base"],              // Flash
  creator: ["base", "small"],  // Flash, Pro
  pro: ["base", "small", "medium"], // Flash, Pro, Max
};
export const allowedModels = (plan) => PLAN_MODELS[plan] || PLAN_MODELS.free;
export function clampModel(model, plan) {
  const allowed = allowedModels(plan);
  return allowed.includes(model) ? model : allowed[allowed.length - 1];
}

// Safe projection of a user row for API responses (never leaks the hash).
export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, email: u.email, name: u.name, role: u.role, plan: u.plan,
    status: u.status, credits: u.credits ?? 0,
  };
}
