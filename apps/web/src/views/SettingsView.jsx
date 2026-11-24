import { useState } from "react";
import { authApi, useAuth } from "../auth.js";
import { navigate } from "../router.js";
import { Avatar, ROLE_LABEL } from "../components/UserMenu.jsx";
import { GoogleG } from "../components/PlatformIcon.jsx";
import { CheckIcon, Spinner } from "../components/Icons.jsx";

function Section({ title, description, children, danger = false }) {
  return (
    <section className={`card grid gap-6 p-6 sm:p-8 lg:grid-cols-[280px_minmax(0,1fr)] ${danger ? "border-magenta/30" : ""}`}>
      <div>
        <h2 className={`font-display text-lg font-bold ${danger ? "text-magenta" : ""}`}>{title}</h2>
        <p className="mt-1 text-sm text-ink-500">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function useAction() {
  const [state, setState] = useState({ busy: false, error: null, ok: null });
  const run = async (fn, okMsg) => {
    setState({ busy: true, error: null, ok: null });
    try {
      await fn();
      setState({ busy: false, error: null, ok: okMsg });
    } catch (e) {
      setState({ busy: false, error: e.message, ok: null });
    }
  };
  return [state, run];
}

function Feedback({ state }) {
  if (state.error) return <p className="mt-3 text-sm text-magenta">{state.error}</p>;
  if (state.ok) return <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-pine"><CheckIcon width="15" height="15" /> {state.ok}</p>;
  return null;
}

export default function SettingsView() {
  const { user } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [profile, runProfile] = useAction();
  const [pw, runPw] = useAction();
  const [sess, runSess] = useAction();
  const [del, runDel] = useAction();
  if (!user) return null;

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-8 flex items-center gap-4">
        <Avatar name={user.name} size={56} />
        <div>
          <h1 className="page-title">Account settings</h1>
          <p className="mt-1 text-sm text-ink-500">
            {user.email} · <span className="font-semibold text-clay-600">{user.planLabel} plan</span> · {ROLE_LABEL[user.role]}
          </p>
        </div>
      </div>

      <div className="space-y-6">
        <Section title="Profile" description="How your name appears in ReelForge.">
          <form onSubmit={(e) => { e.preventDefault(); runProfile(() => authApi.updateProfile(name), "Saved"); }} className="grid gap-4 sm:max-w-md">
            <div><label className="label">Name</label><input className="input py-3" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><label className="label">Email</label><input className="input py-3 text-ink-400" value={user.email} disabled /></div>
            <div><button className="btn-primary px-5 py-2.5 text-sm" disabled={profile.busy || name.trim() === user.name}>{profile.busy && <Spinner width="16" height="16" />} Save changes</button></div>
            <Feedback state={profile} />
          </form>
        </Section>

        <Section title="Password" description={user.hasPassword ? "Changing it signs you out on every other device." : "You sign in with Google. Add a password to also log in by email."}>
          <form onSubmit={(e) => { e.preventDefault(); runPw(async () => { await authApi.changePassword(current, next); setCurrent(""); setNext(""); }, "Password updated. Other devices were signed out."); }} className="grid gap-4 sm:max-w-md">
            {user.googleLinked && (
              <p className="flex items-center gap-2 rounded-xl border border-line bg-cream-50 px-3 py-2.5 text-sm text-ink-600"><GoogleG size={18} /> Google sign-in is linked</p>
            )}
            {user.hasPassword && (
              <div><label className="label">Current password</label><input type="password" autoComplete="current-password" className="input py-3" value={current} onChange={(e) => setCurrent(e.target.value)} /></div>
            )}
            <div><label className="label">New password</label><input type="password" autoComplete="new-password" className="input py-3" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 8 characters" /></div>
            <div><button className="btn-primary px-5 py-2.5 text-sm" disabled={pw.busy || next.length < 8}>{pw.busy && <Spinner width="16" height="16" />} {user.hasPassword ? "Update password" : "Set password"}</button></div>
            <Feedback state={pw} />
          </form>
        </Section>

        <Section title="Sessions" description="Lost a device or signed in somewhere shared? Sign out everywhere, including here.">
          <button className="btn-ghost" disabled={sess.busy} onClick={() => runSess(async () => { await authApi.logoutAll(); navigate("/login"); }, "Signed out")}>
            {sess.busy && <Spinner width="16" height="16" />} Sign out of all devices
          </button>
          <Feedback state={sess} />
        </Section>

        <Section danger title="Delete account" description="Permanently deletes your projects, clips, connected channels and scheduled posts. This can't be undone.">
          <div className="grid gap-4 sm:max-w-md">
            <div>
              <label className="label">{user.hasPassword ? "Confirm with your password" : "Type your email to confirm"}</label>
              <input type={user.hasPassword ? "password" : "email"} className="input py-3" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            <div>
              <button
                className="inline-flex items-center gap-2 rounded-full bg-magenta px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                disabled={del.busy || !confirm}
                onClick={() => window.confirm("Delete your ReelForge account and everything in it?") &&
                  runDel(async () => { await authApi.deleteAccount(user.hasPassword ? { password: confirm } : { email: confirm }); navigate("/"); }, "Deleted")}
              >
                {del.busy && <Spinner width="16" height="16" />} Delete my account
              </button>
            </div>
            <Feedback state={del} />
          </div>
        </Section>
      </div>
    </div>
  );
}
