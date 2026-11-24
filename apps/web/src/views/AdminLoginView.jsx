import { useState } from "react";
import { refreshAuth, useAuth } from "../auth.js";
import { LockIcon, Spinner, ArrowRight } from "../components/Icons.jsx";

// Staff-only sign-in, shown only at the secret ADMIN_PATH.
export default function AdminLoginView({ adminPath }) {
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/admin-login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, path: adminPath }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Sign-in failed.");
      setPassword("");
      await refreshAuth();
      window.dispatchEvent(new Event("reelforge:auth-changed"));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="landing-dark relative grid min-h-screen place-items-center overflow-hidden px-5 py-16">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div className="pointer-events-none absolute left-1/2 top-[-14rem] h-[34rem] w-[48rem] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.35),transparent)]" />
      <div className="relative w-full max-w-sm animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/brand/mark.png" alt="" className="h-14 w-14" />
          <p className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-lavender">
            <LockIcon width="12" height="12" /> Restricted
          </p>
          <h1 className="mt-4 font-display text-3xl font-bold tracking-tight">Admin sign-in</h1>
          <p className="mt-2 text-sm text-cream-100/60">Staff and administrators only. Every sign-in is logged.</p>
        </div>

        {user && user.role === "user" && (
          <p className="mb-4 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-cream-100/75">
            You're signed in as {user.email}, which doesn't have admin access. Sign in with a staff account below.
          </p>
        )}

        <form onSubmit={submit} className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur" noValidate>
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-cream-100/50" htmlFor="a-email">Email</label>
            <input id="a-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-night-800 px-3.5 py-3 text-sm text-cream-50 placeholder:text-cream-100/30 focus:border-lavender/60 focus:outline-none focus:ring-4 focus:ring-lavender/10" placeholder="admin@company.com" />
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-cream-100/50" htmlFor="a-pass">Password</label>
            <input id="a-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-night-800 px-3.5 py-3 text-sm text-cream-50 focus:border-lavender/60 focus:outline-none focus:ring-4 focus:ring-lavender/10" />
          </div>
          {error && <p role="alert" className="rounded-xl border border-magenta/40 bg-magenta/10 px-3 py-2.5 text-sm text-[#ff9fc2]">{error}</p>}
          <button className="btn-primary w-full py-3.5" disabled={busy || !email || !password}>
            {busy ? <Spinner width="18" height="18" /> : <LockIcon width="16" height="16" />} Sign in to admin <ArrowRight width="16" height="16" />
          </button>
        </form>
        <p className="mt-6 text-center text-xs text-cream-100/40"><a href="#/" className="hover:text-cream-100">← Back to ReelForge</a></p>
      </div>
    </div>
  );
}
