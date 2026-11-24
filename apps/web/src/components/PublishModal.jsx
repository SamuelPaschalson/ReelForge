import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { listSocialAccounts, publishClip } from "../api.js";
import { XIcon, Spinner, CheckIcon, ArrowRight } from "./Icons.jsx";

export default function PublishModal({ projectId, clipKey, clipTitle, onClose, onManageAccounts }) {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState(null);
  const [platform, setPlatform] = useState("");
  const [title, setTitle] = useState(clipTitle || "");
  const [description, setDescription] = useState("");
  const [privacy, setPrivacy] = useState("private");
  const [schedule, setSchedule] = useState(false);
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (user) listSocialAccounts().then((a) => { setAccounts(a); if (a[0]) setPlatform(a[0].platform); });
    else setAccounts([]);
  }, [user]);

  async function submit() {
    setErr(null); setBusy(true);
    try {
      const scheduleAt = schedule && when ? Date.parse(when) : null;
      const job = await publishClip(projectId, clipKey, { platform, title, description, privacy, scheduleAt });
      setDone(job);
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const noAccounts = accounts && accounts.length === 0;

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-md overflow-hidden rounded-xl2 border border-line bg-paper shadow-lift animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="text-lg font-semibold">Publish clip</h2>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-ink-400 transition hover:bg-cream-100 hover:text-ink">
            <XIcon width="18" height="18" />
          </button>
        </div>

        {done ? (
          <div className="p-8 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-pine-100 text-pine"><CheckIcon width="24" height="24" /></span>
            <p className="mt-4 font-medium text-ink">{done.status === "scheduled" ? "Scheduled" : "Publishing started"}</p>
            <p className="mt-1 text-sm text-ink-500">Track it under your publishing activity.</p>
            <button onClick={onClose} className="btn-primary mx-auto mt-5">Done</button>
          </div>
        ) : accounts === null ? (
          <div className="grid place-items-center py-16 text-clay"><Spinner width="24" height="24" /></div>
        ) : noAccounts ? (
          <div className="p-8 text-center">
            <p className="text-sm text-ink-500">{user ? "Connect a social account to publish." : "Sign in and connect an account to publish."}</p>
            <button onClick={() => { onClose(); onManageAccounts(); }} className="btn-primary mx-auto mt-4">
              {user ? "Connect an account" : "Sign in"} <ArrowRight width="16" height="16" />
            </button>
          </div>
        ) : (
          <div className="space-y-4 p-6">
            <Labeled label="Platform">
              <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="input">
                {accounts.map((a) => <option key={a.id} value={a.platform}>{a.platform} — {a.accountName}</option>)}
              </select>
            </Labeled>
            <Labeled label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} className="input" placeholder="Clip title" /></Labeled>
            <Labeled label="Description"><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="input resize-none" placeholder="Optional" /></Labeled>
            <Labeled label="Privacy">
              <select value={privacy} onChange={(e) => setPrivacy(e.target.value)} className="input">
                <option value="private">Private</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
            </Labeled>
            <label className="flex items-center gap-2 text-sm text-ink-600">
              <input type="checkbox" checked={schedule} onChange={(e) => setSchedule(e.target.checked)} /> Schedule for later
            </label>
            {schedule && <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="input" />}

            {err && <p className="rounded-xl border border-clay/30 bg-clay-100 px-4 py-2.5 text-sm text-clay-600">{err}</p>}
            <button onClick={submit} disabled={busy || !platform} className="btn-primary w-full">
              {busy ? <Spinner width="18" height="18" /> : schedule ? "Schedule" : "Publish now"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Labeled({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-400">{label}</span>
      {children}
    </label>
  );
}
