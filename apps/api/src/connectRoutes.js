import { Router } from "express";
import { nanoid } from "nanoid";
import { authRequired } from "./auth.js";
import { dbEnabled, listSocialAccounts, deleteSocialAccount, upsertSocialAccount } from "./db.js";
import { platformStatus } from "./publishers/index.js";
import youtube from "./publishers/youtube.js";

const router = Router();
const WEB_URL = process.env.WEB_URL || "http://localhost:5173";

// Which platforms exist + whether their app creds are configured on the server.
router.get("/platforms", (_req, res) => res.json(platformStatus()));

// The current user's connected accounts (no tokens exposed).
router.get("/accounts", authRequired, async (req, res) => {
  res.json(await listSocialAccounts(req.user.id));
});

router.delete("/accounts/:id", authRequired, async (req, res) => {
  const ok = await deleteSocialAccount(req.params.id, req.user.id);
  if (!ok) return res.status(404).json({ error: "Not found." });
  res.json({ ok: true });
});

// ---- YouTube connect (OAuth with upload scope, offline for refresh token) ---
const YT_REDIRECT = `${WEB_URL}/api/connect/youtube/callback`;

router.get("/youtube", authRequired, (req, res) => {
  if (!youtube.configured()) return res.status(503).send("YouTube connect isn't configured (GOOGLE_CLIENT_ID/SECRET).");
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: YT_REDIRECT,
    response_type: "code",
    scope: [...youtube.scopes, "https://www.googleapis.com/auth/youtube.readonly"].join(" "),
    access_type: "offline",
    prompt: "consent",
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

router.get("/youtube/callback", authRequired, async (req, res) => {
  if (!dbEnabled()) return res.redirect(`${WEB_URL}/?connect_error=db`);
  const code = req.query.code;
  if (!code) return res.redirect(`${WEB_URL}/?connect_error=cancelled`);
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: YT_REDIRECT, grant_type: "authorization_code",
      }),
    });
    const tokens = await tokenRes.json();
    if (!tokens.access_token) throw new Error("token exchange failed");

    // Fetch the channel name for display.
    let channelName = "YouTube channel";
    let channelId = null;
    try {
      const ch = await fetch(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: { Authorization: `Bearer ${tokens.access_token}` } }
      ).then((r) => r.json());
      const item = ch.items?.[0];
      if (item) { channelName = item.snippet?.title || channelName; channelId = item.id; }
    } catch { /* non-fatal */ }

    await upsertSocialAccount({
      id: nanoid(16),
      userId: req.user.id,
      platform: "youtube",
      accountName: channelName,
      accountRef: channelId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || null,
      expiresAt: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : null,
    });
    res.redirect(`${WEB_URL}/?connected=youtube`);
  } catch {
    res.redirect(`${WEB_URL}/?connect_error=youtube`);
  }
});

export default router;
