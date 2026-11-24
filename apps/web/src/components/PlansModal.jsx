import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { XIcon, CheckIcon, Spinner, BoltIcon } from "./Icons.jsx";

const PLANS = [
  { id: "free", name: "Free", price: "$0", model: "Flash model", perks: ["Flash model", "All aspect ratios", "Burned-in captions"] },
  { id: "creator", name: "Creator", price: "$19", model: "Flash + Pro models", perks: ["Flash + Pro models", "Faster processing", "LLM clip ranking"] },
  { id: "pro", name: "Pro", price: "$39", model: "All models incl. Max", perks: ["Flash + Pro + Max models", "Team workspaces", "API access"] },
];

export default function PlansModal({ onClose }) {
  const { user, changePlan } = useAuth();
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function choose(id) {
    if (id === user?.plan) return;
    setErr(null);
    setBusy(id);
    try { await changePlan(id); onClose(); }
    catch (e) { setErr(e.message); }
    finally { setBusy(null); }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-2xl overflow-hidden rounded-xl2 border border-line bg-paper shadow-lift animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold">Choose your plan</h2>
            <p className="text-xs text-ink-400">Mock billing — switching is instant and free while in development.</p>
          </div>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-ink-400 transition hover:bg-cream-100 hover:text-ink">
            <XIcon width="18" height="18" />
          </button>
        </div>

        <div className="grid gap-4 p-6 sm:grid-cols-3">
          {PLANS.map((p) => {
            const current = p.id === user?.plan;
            return (
              <div key={p.id} className={`flex flex-col rounded-xl2 border p-5 ${current ? "border-clay/50 bg-clay-100/40" : "border-line bg-cream-50"}`}>
                <div className="flex items-center gap-1.5">
                  <h3 className="font-semibold">{p.name}</h3>
                  {p.id === "pro" && <BoltIcon width="14" height="14" className="text-clay" />}
                </div>
                <p className="mt-1 font-display text-2xl font-semibold">{p.price}<span className="text-sm text-ink-400">/mo</span></p>
                <ul className="mt-4 flex-1 space-y-2 text-sm">
                  {p.perks.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-ink-600">
                      <span className="mt-0.5 text-pine"><CheckIcon width="15" height="15" /></span>{f}
                    </li>
                  ))}
                </ul>
                <button
                  disabled={current || busy}
                  onClick={() => choose(p.id)}
                  className={`mt-5 w-full ${current ? "btn-ghost cursor-default justify-center" : "btn-primary"}`}
                >
                  {busy === p.id ? <Spinner width="16" height="16" /> : current ? "Current plan" : "Switch"}
                </button>
              </div>
            );
          })}
        </div>
        {err && <p className="px-6 pb-5 text-sm text-clay-600">{err}</p>}
      </div>
    </div>
  );
}
