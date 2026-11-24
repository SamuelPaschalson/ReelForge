import { useEffect, useMemo, useState } from "react";
import { login, signup, useAuth } from "../auth.js";
import { navigate } from "../router.js";
import { GoogleG } from "../components/PlatformIcon.jsx";
import PlatformIcon from "../components/PlatformIcon.jsx";
import { ArrowRight, CheckIcon, Spinner } from "../components/Icons.jsx";

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s += 1;
  if (pw.length >= 12) s += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s += 1;
  if (/\d/.test(pw)) s += 1;
  if (/[^A-Za-z0-9]/.test(pw)) s += 1;
  return Math.min(4, s);
}
const STRENGTH = [
  ["Too short", "bg-magenta"], ["Weak", "bg-magenta"], ["Okay", "bg-honey"], ["Good", "bg-pine-500"], ["Strong", "bg-pine"],
];

function EyeIcon({ open }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  );
}

function BrandPanel() {
  const points = [
    "AI finds the moments worth posting",
    "Face-tracked vertical framing and animated captions",
    "Publish or schedule to every platform in one click",
  ];
  return (
    <div className="landing-dark relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div className="pointer-events-none absolute -left-40 -top-40 h-[40rem] w-[40rem] rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.35),transparent)]" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(closest-side,rgba(255,45,122,0.22),transparent)]" />
      <a href="#/" className="relative w-fit"><img src="/brand/logo-light.png" alt="ReelForge" className="h-9 w-auto" /></a>
      <div className="relative">
        <h2 className="h-hero text-5xl leading-[1.02] xl:text-6xl">
          One long video.<br />A month of <span className="text-gradient">shorts.</span>
        </h2>
        <ul className="mt-10 space-y-4">
          {points.map((p) => (
            <li key={p} className="flex items-center gap-3 text-lg text-cream-100/80">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-honey"><CheckIcon width="15" height="15" /></span>
              {p}
            </li>
          ))}
        </ul>
      </div>
      <div className="relative flex items-center gap-3">
        {["youtube", "tiktok", "instagram", "facebook"].map((p) => <PlatformIcon key={p} platform={p} size={40} />)}
        <span className="ml-2 text-sm text-cream-100/55">Publishes everywhere your audience scrolls</span>
      </div>
    </div>
  );
}

export default function AuthView({ mode = "login", params }) {
  const { user, google } = useAuth();
  const isSignup = mode === "signup";
  const next = (() => {
    const n = params?.get("next");
    return n && n.startsWith("/") ? n : "/projects";
  })();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(params?.get("error") || null);
  const s = useMemo(() => strength(password), [password]);

  useEffect(() => {
    if (user) navigate(next);
  }, [user, next]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (isSignup) await signup(name, email, password);
      else await login(email, password);
      navigate(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const switchHref = `#/${isSignup ? "login" : "signup"}${next !== "/projects" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <div className="grid min-h-[calc(100vh-4rem)] lg:min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <BrandPanel />
      <div className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-md animate-fade-up">
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
            {isSignup ? "Create your account" : "Welcome back"}
          </h1>
          <p className="mt-2 text-ink-500">
            {isSignup ? "Free to start. No credit card needed." : "Log in to your clips, schedule and connected channels."}
          </p>

          {google && (
            <>
              <a href={`/api/auth/google?next=${encodeURIComponent(next)}`}
                className="mt-8 flex w-full items-center justify-center gap-3 rounded-xl border border-line bg-paper px-4 py-3 font-semibold text-ink shadow-soft transition hover:-translate-y-0.5 hover:border-ink-400/40">
                <GoogleG size={20} /> Continue with Google
              </a>
              <div className="my-6 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-ink-400">
                <span className="h-px flex-1 bg-line" /> or with email <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}

          <form onSubmit={submit} className={`space-y-4 ${google ? "" : "mt-8"}`} noValidate>
            {isSignup && (
              <div>
                <label className="label" htmlFor="name">Your name</label>
                <input id="name" className="input py-3" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" required />
              </div>
            )}
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" type="email" className="input py-3" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <div className="relative">
                <input id="password" type={show ? "text" : "password"} className="input py-3 pr-11" value={password}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  onChange={(e) => setPassword(e.target.value)} placeholder={isSignup ? "At least 8 characters" : "Your password"} required />
                <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 grid w-11 place-items-center text-ink-400 hover:text-ink">
                  <EyeIcon open={show} />
                </button>
              </div>
              {isSignup && password && (
                <div className="mt-2 flex items-center gap-3">
                  <div className="flex flex-1 gap-1">
                    {[0, 1, 2, 3].map((i) => (
                      <span key={i} className={`h-1.5 flex-1 rounded-full transition ${i < s ? STRENGTH[s][1] : "bg-cream-200"}`} />
                    ))}
                  </div>
                  <span className="w-16 text-right text-xs font-semibold text-ink-500">{STRENGTH[s][0]}</span>
                </div>
              )}
            </div>

            {error && <p role="alert" className="animate-fade-up rounded-xl border border-magenta/30 bg-magenta-100 px-4 py-3 text-sm text-magenta">{error}</p>}

            <button type="submit" disabled={busy} className="btn-primary w-full py-3.5 text-[15px]">
              {busy ? <Spinner width="18" height="18" /> : null}
              {isSignup ? "Create free account" : "Log in"}
              {!busy && <ArrowRight width="18" height="18" />}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-ink-500">
            {isSignup ? "Already have an account?" : "New to ReelForge?"}{" "}
            <a href={switchHref} className="font-semibold text-clay hover:text-clay-600">{isSignup ? "Log in" : "Create an account"}</a>
          </p>
          {isSignup && (
            <p className="mt-6 text-center text-xs leading-relaxed text-ink-400">
              By creating an account you agree to our <a href="#/terms" className="font-semibold text-ink-600 underline underline-offset-2 hover:text-clay">Terms of Service</a> and <a href="#/privacy" className="font-semibold text-ink-600 underline underline-offset-2 hover:text-clay">Privacy Policy</a>, and to only upload and publish content you have the rights to.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
