import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { listBrandKits, createBrandKit, deleteBrandKit } from "../api.js";
import CaptionDesigner from "./CaptionDesigner.jsx";
import { XIcon, Spinner, PlusIcon } from "./Icons.jsx";

export default function BrandKitModal({ onClose, onSignIn }) {
  const { user } = useAuth();
  const [kits, setKits] = useState(null);
  const [name, setName] = useState("");
  const [config, setConfig] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (user) listBrandKits().then(setKits).catch(() => setKits([]));
  }, [user]);

  async function save() {
    if (!name.trim()) { setErr("Give your brand kit a name."); return; }
    setErr(null); setBusy(true);
    try {
      const kit = await createBrandKit(name.trim(), config || { preset: "bold_center" });
      setKits((k) => [kit, ...(k || [])]);
      setName("");
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  async function remove(id) {
    try { await deleteBrandKit(id); setKits((k) => k.filter((x) => x.id !== id)); }
    catch (e) { setErr(e.message); }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-lg overflow-hidden rounded-xl2 border border-line bg-paper shadow-lift animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold">Brand kits</h2>
            <p className="text-xs text-ink-400">Save caption &amp; brand styles to reuse on every video.</p>
          </div>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-ink-400 transition hover:bg-cream-100 hover:text-ink">
            <XIcon width="18" height="18" />
          </button>
        </div>

        {!user ? (
          <div className="p-8 text-center">
            <p className="text-sm text-ink-500">Sign in to save and reuse brand kits.</p>
            <button onClick={() => { onClose(); onSignIn(); }} className="btn-primary mx-auto mt-4">Sign in</button>
          </div>
        ) : (
          <div className="max-h-[70vh] space-y-5 overflow-y-auto p-6">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Your kits</p>
              {kits === null ? (
                <div className="grid place-items-center py-6 text-clay"><Spinner width="22" height="22" /></div>
              ) : kits.length === 0 ? (
                <p className="rounded-xl border border-line bg-cream-50 px-4 py-4 text-sm text-ink-400">No brand kits yet — design one below.</p>
              ) : (
                <ul className="space-y-2">
                  {kits.map((k) => (
                    <li key={k.id} className="flex items-center justify-between rounded-xl border border-line bg-cream-50 px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="h-5 w-5 rounded-full border border-line" style={{ background: k.config?.textColor || "#fff" }} />
                        <span className="text-sm font-medium text-ink">{k.name}</span>
                      </div>
                      <button onClick={() => remove(k.id)} className="text-xs font-medium text-clay-600 hover:underline">Delete</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-line pt-5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">New brand kit</p>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Kit name (e.g. Channel style)"
                className="mb-3 w-full rounded-xl border border-line bg-cream-50 px-4 py-2.5 text-sm text-ink placeholder:text-ink-400 focus:border-clay-300 focus:outline-none"
              />
              <CaptionDesigner basePreset="bold_center" onChange={setConfig} />
              {err && <p className="mt-3 text-sm text-clay-600">{err}</p>}
              <button onClick={save} disabled={busy} className="btn-primary mt-4 w-full">
                {busy ? <Spinner width="18" height="18" /> : <><PlusIcon width="18" height="18" /> Save brand kit</>}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
