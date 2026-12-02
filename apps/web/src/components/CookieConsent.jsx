import { useEffect, useState } from "react";

// Cookie settings for essential session cookies and first-party product
// analytics. Analytics default to on and stop when the visitor saves
// Essential only in the banner or Cookie settings.

const KEY = "rf_cookie_consent";
const VERSION = 1;
const OPEN_EVENT = "reelforge:cookie-settings";

const ESSENTIAL = [
  ["rf_session", "Keeps you signed in. Secure, HttpOnly."],
  ["rf_guest", "Keeps the projects you made without an account for 24 hours."],
  ["rf_oauth", "Short-lived, only while you connect a channel or sign in with Google."],
];

export function readConsent() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    return v && v.v === VERSION ? v : null;
  } catch {
    return null;
  }
}

export function hasConsent(kind) {
  if (kind === "essential") return true;
  // Product analytics use an opt-out default: enabled until the visitor saves
  // an Essential-only choice. Any saved choice is respected immediately.
  return readConsent()?.[kind] ?? true;
}

export function openCookieSettings() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

function Switch({ on, onChange, disabled, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange?.(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-clay" : "bg-cream-200"} ${disabled ? "cursor-not-allowed opacity-70" : ""}`}>
      <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} />
    </button>
  );
}

export default function CookieConsent() {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [analytics, setAnalytics] = useState(false);

  useEffect(() => {
    const saved = readConsent();
    setAnalytics(saved ? !!saved.analytics : true);
    let t;
    if (!saved) t = setTimeout(() => setOpen(true), 900);
    const reopen = () => {
      setAnalytics(readConsent()?.analytics ?? true);
      setDetails(true);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, reopen);
    return () => { clearTimeout(t); window.removeEventListener(OPEN_EVENT, reopen); };
  }, []);

  function save(choice) {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, analytics: choice, at: new Date().toISOString() }));
    if (!choice) {
      try { localStorage.removeItem("rf_analytics_visitor"); } catch { /* storage may be unavailable */ }
    }
    setOpen(false);
    setDetails(false);
    window.dispatchEvent(new Event("reelforge:analytics-consent-changed"));
  }

  if (!open) return null;
  return (
    <div role="dialog" aria-modal="false" aria-labelledby="cookie-title"
      className="fixed inset-x-3 bottom-3 z-[60] animate-fade-up sm:inset-x-auto sm:bottom-5 sm:left-5 sm:w-[420px]">
      <div className="relative overflow-hidden rounded-[24px] border border-white/20 bg-night/80 text-cream-50 shadow-[0_30px_80px_-24px_rgba(11,7,32,0.75),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-2xl backdrop-saturate-150">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_0%_0%,rgba(108,71,255,0.28),transparent_60%),radial-gradient(90%_70%_at_100%_100%,rgba(255,45,122,0.16),transparent_60%)]" />
        <div className="relative p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="hidden h-10 w-10 shrink-0 sm:grid place-items-center rounded-xl border border-white/15 bg-white/10" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.5A9 9 0 1 1 11.5 3a3 3 0 0 0 3.5 3.5 3 3 0 0 0 3.5 3.5 3 3 0 0 0 2.5 2.5Z" />
                <circle cx="8.5" cy="11" r="1" fill="currentColor" /><circle cx="12" cy="16" r="1" fill="currentColor" /><circle cx="15.5" cy="12.5" r="0.8" fill="currentColor" />
              </svg>
            </span>
            <div className="min-w-0">
              <h2 id="cookie-title" className="font-display text-base font-extrabold leading-tight sm:text-lg">Cookies, kept simple</h2>
              {/* Phones get the short version; the full text shows on larger screens. */}
              <p className="mt-1 text-xs leading-relaxed text-cream-100/70 sm:hidden">Essential cookies run RinDrow; analytics are first-party only. No ads or tracking.</p>
              <p className="mt-1.5 hidden text-sm leading-relaxed text-cream-100/70 sm:block">
                We use essential cookies to run RinDrow. First-party product analytics are on by default; choose Essential only to turn them off.
                No ads or cross-site tracking.
              </p>
            </div>
          </div>

          {details && (
            <div className="mt-4 space-y-2.5 animate-fade-up">
              <div className="rounded-xl border border-white/10 bg-white/[0.07] p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-bold">Essential</p>
                  <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-cream-100/50">Always on <Switch on disabled label="Essential cookies" /></span>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {ESSENTIAL.map(([name, what]) => (
                    <li key={name} className="text-xs text-cream-100/60"><code className="mr-1.5 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-cream-50">{name}</code>{what}</li>
                  ))}
                </ul>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.07] p-3.5">
                <div>
                  <p className="text-sm font-bold">Product analytics</p>
                  <p className="mt-0.5 text-xs text-cream-100/60">First-party page and action metrics, linked to your account when signed in. On by default; you can turn them off here.</p>
                </div>
                <Switch on={analytics} onChange={setAnalytics} label="Product analytics" />
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2 sm:mt-5">
            {details ? (
              <button type="button" onClick={() => save(analytics)} className="btn-accent flex-1 justify-center px-5 py-2.5 text-sm">Save choices</button>
            ) : (
              <button type="button" onClick={() => save(true)} className="btn-accent flex-1 justify-center px-5 py-2.5 text-sm">Accept all</button>
            )}
            <button type="button" onClick={() => save(false)}
              className="flex-1 rounded-full border border-white/20 px-5 py-2.5 text-sm font-bold text-cream-50 transition hover:bg-white/10">
              Essential only
            </button>
            {!details && (
              <button type="button" onClick={() => setDetails(true)} className="w-full pt-1 text-center text-xs font-semibold text-cream-100/60 underline-offset-4 hover:text-cream-50 hover:underline">
                Choose what we use
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
