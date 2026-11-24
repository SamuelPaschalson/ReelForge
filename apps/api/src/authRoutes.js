import { Router } from "express";
import { nanoid } from "nanoid";

import {
  dbEnabled, getUserByEmail, getUserById, getUserByGoogleId, createUser, countUsers,
} from "./db.js";
import {
  hashPassword, verifyPassword, signToken, setAuthCookie, clearAuthCookie,
  publicUser, oauthConfigured,
} from "./auth.js";

const router = Router();

const WEB_URL = process.env.WEB_URL || "http://localhost:5173";
const validEmail = (e) => typeof e === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

function requireDb(res) {
  if (!dbEnabled()) {
    res.status(503).json({ error: "Accounts need the database to be configured." });
    return false;
  }
  return true;
}

function issue(res, user) {
  setAuthCookie(res, signToken(user));
  res.json({ user: publicUser(user) });
}

// Super-admin seeding:
//  - if SUPERADMIN_EMAIL is set, ONLY that email becomes super admin;
//  - otherwise, the very first account created becomes super admin.
async function roleForNewUser(email) {
  const seed = process.env.SUPERADMIN_EMAIL;
  if (seed) return email.toLowerCase() === seed.toLowerCase() ? "superadmin" : "user";
  return (await countUsers()) === 0 ? "superadmin" : "user";
}

router.post("/signup", async (req, res) => {
  if (!requireDb(res)) return;
  const { email, password, name } = req.body || {};
  if (!validEmail(email) || !password || password.length < 8) {
    return res.status(400).json({ error: "Enter a valid email and a password of at least 8 characters." });
  }
  if (await getUserByEmail(email.toLowerCase())) {
    return res.status(409).json({ error: "An account with that email already exists." });
  }
  const user = await createUser({
    id: nanoid(16),
    email: email.toLowerCase(),
    name: (name || "").trim() || null,
    passwordHash: await hashPassword(password),
    role: await roleForNewUser(email),
  });
  issue(res, user);
});

router.post("/login", async (req, res) => {
  if (!requireDb(res)) return;
  const { email, password } = req.body || {};
  const user = await getUserByEmail((email || "").toLowerCase());
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  if (user.status !== "active") return res.status(403).json({ error: "This account is suspended." });
  issue(res, user);
});

router.post("/logout", (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get("/me", (req, res) => {
  res.json({ user: publicUser(req.user), oauth: oauthConfigured() });
});

// ---- Google OAuth (active only when GOOGLE_CLIENT_ID/SECRET are set) --------
const REDIRECT_URI = `${WEB_URL}/api/auth/google/callback`;

router.get("/google", (req, res) => {
  if (!oauthConfigured()) return res.status(503).send("Google sign-in is not configured.");
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

router.get("/google/callback", async (req, res) => {
  if (!oauthConfigured()) return res.status(503).send("Google sign-in is not configured.");
  if (!dbEnabled()) return res.redirect(`${WEB_URL}/?auth_error=db`);
  const code = req.query.code;
  if (!code) return res.redirect(`${WEB_URL}/?auth_error=cancelled`);
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: REDIRECT_URI,
        grant_type: "authorization_code",
      }),
    });
    const tokens = await tokenRes.json();
    if (!tokens.access_token) throw new Error("token exchange failed");

    const profileRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const profile = await profileRes.json(); // { id, email, name }
    if (!profile.email) throw new Error("no email from Google");

    let user = (await getUserByGoogleId(profile.id)) || (await getUserByEmail(profile.email.toLowerCase()));
    if (!user) {
      user = await createUser({
        id: nanoid(16),
        email: profile.email.toLowerCase(),
        name: profile.name || null,
        googleId: profile.id,
        role: await roleForNewUser(profile.email),
      });
    }
    setAuthCookie(res, signToken(user));
    res.redirect(`${WEB_URL}/`);
  } catch (e) {
    res.redirect(`${WEB_URL}/?auth_error=google`);
  }
});

export default router;
