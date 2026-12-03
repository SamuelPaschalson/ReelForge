import { useEffect, useRef } from "react";

// Cloudflare Turnstile: a quiet "are you human" check for visitors who aren't
// signed in (sign-up, guest projects, waitlist). Usually invisible; it only
// shows a small box when Cloudflare wants an interaction. Tokens are one-time,
// so each protected request takes the current one and a fresh one is fetched.

let token = null;
let widgetId = null;

// Header for a protected request; the token is used up, so start a new one.
export function humanHeaders() {
  const t = token;
  token = null;
  if (widgetId != null && window.turnstile) {
    try { window.turnstile.reset(widgetId); } catch { /* ignore */ }
  }
  return t ? { "X-Turnstile-Token": t } : {};
}

let scriptPromise = null;
function loadScript() {
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { scriptPromise = null; reject(new Error("Turnstile failed to load")); };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

export default function HumanCheck({ siteKey }) {
  const box = useRef(null);
  useEffect(() => {
    if (!siteKey) return undefined;
    let cancelled = false;
    loadScript().then(() => {
      if (cancelled || !box.current || !window.turnstile) return;
      widgetId = window.turnstile.render(box.current, {
        sitekey: siteKey,
        appearance: "interaction-only",       // invisible unless Cloudflare needs a click
        "refresh-expired": "auto",
        callback: (t) => { token = t; },
        "expired-callback": () => { token = null; },
        "error-callback": () => { token = null; },
      });
    }).catch(() => { /* blocked by an extension: the server will ask again */ });
    return () => {
      cancelled = true;
      if (widgetId != null && window.turnstile) {
        try { window.turnstile.remove(widgetId); } catch { /* ignore */ }
      }
      widgetId = null;
      token = null;
    };
  }, [siteKey]);
  if (!siteKey) return null;
  return <div ref={box} className="fixed bottom-3 left-3 z-[70]" aria-label="Security check" />;
}
