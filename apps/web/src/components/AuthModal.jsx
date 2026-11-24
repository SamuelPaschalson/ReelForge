import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { XIcon, Spinner, GoogleIcon } from "./Icons.jsx";

export default function AuthModal({ onClose }) {
  const { login, signup, oauth } = useAuth();
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (mode === "login") await login({ email, password });
      else await signup({ email, password, name });
      onClose();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-md overflow-hidden rounded-xl2 border border-line bg-paper shadow-lift animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="text-lg font-semibold">{mode === "login" ? "Welcome back" : "Create your account"}</h2>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-ink-400 transition hover:bg-cream-100 hover:text-ink">
            <XIcon width="18" height="18" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 px-6 py-6">
          {oauth && (
            <>
              <a href="/api/auth/google" className="btn-ghost w-full justify-center py-3">
                <GoogleIcon /> Continue with Google
              </a>
              <div className="flex items-center gap-3 text-xs text-ink-400">
                <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}

          {mode === "signup" && (
            <Input label="Name" value={name} onChange={setName} type="text" placeholder="Your name" />
          )}
          <Input label="Email" value={email} onChange={setEmail} type="email" placeholder="you@example.com" required />
          <Input label="Password" value={password} onChange={setPassword} type="password" placeholder="At least 8 characters" required />

          {err && <p className="rounded-xl border border-clay/30 bg-clay-100 px-4 py-2.5 text-sm text-clay-600">{err}</p>}

          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? <Spinner width="18" height="18" /> : mode === "login" ? "Sign in" : "Create account"}
          </button>

          <p className="text-center text-sm text-ink-500">
            {mode === "login" ? "New to ReelForge? " : "Already have an account? "}
            <button type="button" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setErr(null); }} className="font-medium text-clay hover:underline">
              {mode === "login" ? "Create one" : "Sign in"}
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}

function Input({ label, value, onChange, type, placeholder, required }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-400">{label}</span>
      <input
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-line bg-cream-50 px-4 py-3 text-sm text-ink placeholder:text-ink-400 transition focus:border-clay-300 focus:outline-none"
      />
    </label>
  );
}
