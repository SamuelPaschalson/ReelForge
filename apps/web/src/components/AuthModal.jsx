import { useEffect, useState } from "react";
import { closeGate, login, signup, useAuth, useGate } from "../auth.js";
import { GoogleG } from "./PlatformIcon.jsx";
import { ArrowRight, CheckIcon, Spinner, XIcon } from "./Icons.jsx";

// The "create a free account to continue" moment. Opened by requireAccount()
// when a guest tries to download, publish, or make more projects. On success
// the guest's projects move into the account and the original action resumes.
export default function AuthModal() {
  const reason = useGate();
  const { google } = useAuth();
  const [mode, setMode] = useState("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!reason) return undefined;
    setError(null);
    const onKey = (e) => e.key === "Escape" && closeGate(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reason]);

  if (!reason) return null;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = mode === "signup" ? await signup(name, email, password) : await login(email, password);
      setPassword("");
      closeGate(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const here = window.location.hash.replace(/^#/, "") || "/projects";

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-night/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => closeGate(null)}>
      <div className="relative grid max-h-[100dvh] w-full animate-pop-in overflow-y-auto rounded-t-[1.6rem] bg-paper shadow-lift sm:max-h-[92vh] sm:max-w-md sm:rounded-[1.6rem] md:max-w-4xl md:grid-cols-[1.05fr_1fr] md:overflow-hidden" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <button onClick={() => closeGate(null)} aria-label="Close" className="absolute right-4 top-4 z-20 grid h-9 w-9 place-items-center rounded-full bg-black/30 text-white backdrop-blur hover:bg-black/50 md:bg-cream-100 md:text-ink-500 md:hover:bg-cream-200 md:hover:text-ink">
          <XIcon width="16" height="16" />
        </button>

        {/* Image side: a studio photo under a dark overlay, with the pitch on top */}
        <div className="relative isolate flex min-h-[220px] flex-col justify-end overflow-hidden bg-night px-6 pb-6 pt-16 text-cream-50 sm:px-7 md:min-h-[600px] md:px-9 md:pb-9">
          <img src="/brand/auth-studio.jpg" alt="" className="absolute inset-0 -z-20 h-full w-full object-cover object-[50%_20%]" />
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-night via-night/80 to-night/20 md:via-night/70 md:to-night/10" />
          <img src="/brand/logo-light.png" alt="RinDrow" className="absolute left-6 top-6 h-7 w-auto sm:left-7 md:left-9 md:top-9" />
          <h2 className="font-display text-xl font-bold leading-snug sm:text-2xl md:text-[1.75rem]">{reason}</h2>
          <ul className="mt-4 hidden space-y-1.5 text-sm text-cream-100/85 sm:block">
            {["Free forever plan, no card needed", "Your projects and clips come with you", "Download, publish and schedule everywhere"].map((t) => (
              <li key={t} className="flex items-center gap-2"><CheckIcon width="14" height="14" className="text-honey" /> {t}</li>
            ))}
          </ul>
        </div>

        {/* Form side */}
        <div className="flex flex-col justify-center px-6 pb-8 pt-6 sm:px-7 md:px-10 md:py-10">
          <p className="mb-5 hidden font-display text-2xl font-bold text-ink md:block">{mode === "signup" ? "Create your account" : "Welcome back"}</p>
          {google && (
            <>
              <a href={`/api/auth/google?next=${encodeURIComponent(here)}`}
                className="flex w-full items-center justify-center gap-3 rounded-xl border border-line bg-paper px-4 py-3 font-semibold text-ink shadow-soft transition">
                <GoogleG size={20} /> Continue with Google
              </a>
              <div className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-ink-400">
                <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}
          <form onSubmit={submit} className="space-y-3" noValidate>
            {mode === "signup" && (
              <input className="input py-3" autoComplete="name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
            )}
            <input className="input py-3" type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className="input py-3" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder={mode === "signup" ? "Password (8+ characters)" : "Password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            {error && <p role="alert" className="rounded-xl border border-magenta/30 bg-magenta-100 px-3 py-2.5 text-sm text-magenta">{error}</p>}
            <button className="btn-primary w-full py-3.5 text-[15px]" disabled={busy}>
              {busy && <Spinner width="18" height="18" />}
              {mode === "signup" ? "Create free account" : "Log in"} {!busy && <ArrowRight width="18" height="18" />}
            </button>
          </form>
          <p className="mt-4 text-center text-sm text-ink-500">
            {mode === "signup" ? "Already have an account?" : "New here?"}{" "}
            <button type="button" className="font-semibold text-clay hover:text-clay-600" onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(null); }}>
              {mode === "signup" ? "Log in" : "Create an account"}
            </button>
          </p>
          {mode === "signup" && (
            <p className="mt-3 text-center text-xs leading-relaxed text-ink-400">
              By continuing you agree to our <a href="/terms" onClick={() => closeGate()} className="font-semibold text-ink-600 underline underline-offset-2">Terms</a> and <a href="/privacy" onClick={() => closeGate()} className="font-semibold text-ink-600 underline underline-offset-2">Privacy Policy</a>.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
