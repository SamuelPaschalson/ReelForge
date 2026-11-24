import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import AdminView from "./AdminView.jsx";
import { Spinner, UsersIcon, ArrowRight } from "../components/Icons.jsx";

// Standalone admin area at /admin — a separate, dark-themed login that only
// grants access to staff / super admins.
export default function AdminPortal() {
  const { user, isStaff, ready, login, logout } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const exit = () => navigate("/");

  async function submit(e) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try { await login({ email, password }); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  if (!ready) {
    return <div className="grid min-h-screen place-items-center bg-ink text-clay"><Spinner width="28" height="28" /></div>;
  }

  // Signed in with admin rights → the management console.
  if (user && isStaff) {
    return (
      <div className="min-h-screen bg-cream">
        <header className="flex items-center justify-between border-b border-line bg-ink px-6 py-3.5 text-cream-50">
          <span className="flex items-center gap-2 font-display font-semibold"><UsersIcon width="18" height="18" className="text-clay-300" /> ReelForge Admin</span>
          <button onClick={exit} className="text-sm text-cream-100/70 hover:text-cream-50">Back to app →</button>
        </header>
        <AdminView onBack={exit} />
      </div>
    );
  }

  // Dark, separate login.
  return (
    <div className="grid min-h-screen place-items-center bg-ink px-4 text-cream-50">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-clay text-white shadow-clay"><UsersIcon width="22" height="22" /></span>
          <h1 className="mt-4 font-display text-2xl font-semibold">Admin access</h1>
          <p className="mt-1 text-sm text-cream-100/60">Staff and super administrators only.</p>
        </div>

        {user && !isStaff ? (
          <div className="rounded-xl2 border border-white/10 bg-white/5 p-6 text-center">
            <p className="text-sm text-cream-100/80">This account doesn't have admin access.</p>
            <button onClick={logout} className="mt-4 rounded-full border border-white/15 px-5 py-2.5 text-sm font-medium hover:bg-white/10">Sign in as another account</button>
            <button onClick={exit} className="mt-2 block w-full text-xs text-cream-100/50 hover:text-cream-100">Back to app</button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 rounded-xl2 border border-white/10 bg-white/5 p-6">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-cream-100/50">Email</span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-ink-700 px-4 py-3 text-sm text-cream-50 placeholder:text-cream-100/30 focus:border-clay focus:outline-none" placeholder="admin@example.com" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-cream-100/50">Password</span>
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-ink-700 px-4 py-3 text-sm text-cream-50 placeholder:text-cream-100/30 focus:border-clay focus:outline-none" placeholder="••••••••" />
            </label>
            {err && <p className="rounded-lg border border-clay/40 bg-clay/10 px-4 py-2.5 text-sm text-clay-300">{err}</p>}
            <button type="submit" disabled={busy} className="btn-primary w-full">
              {busy ? <Spinner width="18" height="18" /> : <>Enter admin <ArrowRight width="18" height="18" /></>}
            </button>
            <button type="button" onClick={exit} className="block w-full text-center text-xs text-cream-100/50 hover:text-cream-100">Back to app</button>
          </form>
        )}
      </div>
    </div>
  );
}
