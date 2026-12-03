// Human check (Cloudflare Turnstile) for the doors bots abuse: email sign-up,
// guest projects and the waitlist. Off until both keys are set in Admin
// (Platforms & keys > Bot protection). Real people usually see nothing; the
// browser solves a quiet challenge and sends a one-time token in the
// X-Turnstile-Token header, which we verify with Cloudflare here.
import { getSetting } from "./settings.js";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export class HumanCheckError extends Error {
  constructor(message) { super(message); this.status = 403; this.code = "human_check"; }
}

export function turnstileSiteKey() {
  const site = getSetting("TURNSTILE_SITE_KEY");
  return site && getSetting("TURNSTILE_SECRET_KEY") ? site : null;
}

// Throws HumanCheckError when the token is missing or rejected. If Cloudflare
// itself can't be reached we let the request through (rate limits still apply)
// rather than lock every visitor out.
export async function requireHuman(req) {
  const secret = getSetting("TURNSTILE_SECRET_KEY");
  if (!secret || !getSetting("TURNSTILE_SITE_KEY")) return;
  const token = String(req.get("x-turnstile-token") || req.body?.turnstileToken || "").slice(0, 2048);
  if (!token) throw new HumanCheckError("Please wait a moment while we check you're human, then try again.");
  let data;
  try {
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: req.ip || "" }),
      signal: AbortSignal.timeout(8000),
    });
    data = await res.json();
  } catch (e) {
    console.warn(`[turnstile] verification unavailable, allowing: ${e.message}`);
    return;
  }
  if (!data?.success) {
    const codes = (data?.["error-codes"] || []).join(",");
    if (/invalid-input-secret|missing-input-secret/.test(codes)) {
      console.warn("[turnstile] the secret key is wrong; check Admin > Bot protection. Allowing for now.");
      return;
    }
    throw new HumanCheckError(/timeout-or-duplicate/.test(codes)
      ? "That check expired. Try again."
      : "We couldn't confirm you're human. Refresh the page and try again.");
  }
}
