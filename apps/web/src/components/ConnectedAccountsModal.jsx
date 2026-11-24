import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { listPlatforms, listSocialAccounts, disconnectAccount } from "../api.js";
import { XIcon, Spinner, CheckIcon } from "./Icons.jsx";

export default function ConnectedAccountsModal({ onClose, onSignIn }) {
  const { user } = useAuth();
  const [platforms, setPlatforms] = useState([]);
  const [accounts, setAccounts] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    listPlatforms().then(setPlatforms).catch(() => {});
    if (user) listSocialAccounts().then(setAccounts).catch(() => setAccounts([]));
    else setAccounts([]);
  }, [user]);

  async function disconnect(id) {
    try { await disconnectAccount(id); setAccounts((a) => a.filter((x) => x.id !== id)); }
    catch (e) { setErr(e.message); }
  }

  const connectedFor = (pid) => (accounts || []).find((a) => a.platform === pid);
  const canConnect = (p) => p.id === "youtube" && p.configured; // others ship once their app is registered

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-lg overflow-hidden rounded-xl2 border border-line bg-paper shadow-lift animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold">Connected accounts</h2>
            <p className="text-xs text-ink-400">Connect a platform to publish clips straight from ReelForge.</p>
          </div>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-ink-400 transition hover:bg-cream-100 hover:text-ink">
            <XIcon width="18" height="18" />
          </button>
        </div>

        {!user ? (
          <div className="p-8 text-center">
            <p className="text-sm text-ink-500">Sign in to connect your social accounts.</p>
            <button onClick={() => { onClose(); onSignIn(); }} className="btn-primary mx-auto mt-4">Sign in</button>
          </div>
        ) : accounts === null ? (
          <div className="grid place-items-center py-16 text-clay"><Spinner width="24" height="24" /></div>
        ) : (
          <div className="space-y-2 p-6">
            {err && <p className="mb-2 rounded-xl border border-clay/30 bg-clay-100 px-4 py-2.5 text-sm text-clay-600">{err}</p>}
            {platforms.map((p) => {
              const acct = connectedFor(p.id);
              return (
                <div key={p.id} className="flex items-center justify-between rounded-xl border border-line bg-cream-50 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-ink">{p.label}</p>
                    {acct ? (
                      <p className="flex items-center gap-1 text-xs text-pine"><CheckIcon width="13" height="13" /> {acct.accountName || "Connected"}</p>
                    ) : (
                      <p className="text-xs text-ink-400">{p.configured ? "Not connected" : "Needs app credentials on the server"}</p>
                    )}
                  </div>
                  {acct ? (
                    <button onClick={() => disconnect(acct.id)} className="text-xs font-medium text-clay-600 hover:underline">Disconnect</button>
                  ) : canConnect(p) ? (
                    <a href={`/api/connect/${p.id}`} className="btn-ghost text-sm">Connect</a>
                  ) : (
                    <span className="rounded-full bg-cream-100 px-3 py-1 text-xs text-ink-400">Coming soon</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
