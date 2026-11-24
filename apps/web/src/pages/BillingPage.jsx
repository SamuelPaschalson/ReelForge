import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { CheckIcon, Spinner, BoltIcon } from "../components/Icons.jsx";

const PLANS = [
  { id: "free", name: "Free", price: "$0", perks: ["Flash model", "All aspect ratios", "Burned-in captions", "Download every clip"] },
  { id: "creator", name: "Creator", price: "$19", perks: ["Flash + Pro models", "Faster processing", "LLM clip ranking", "Brand & caption presets"] },
  { id: "pro", name: "Pro", price: "$39", perks: ["Flash + Pro + Max models", "Team workspaces", "Scheduled publishing", "Analytics", "API access"] },
];

export default function BillingPage() {
  const { user, changePlan } = useAuth();
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);

  async function choose(id) {
    if (id === user?.plan) return;
    setErr(null); setBusy(id);
    try { await changePlan(id); } catch (e) { setErr(e.message); } finally { setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
      {/* Current plan + credits */}
      <div className="glass mb-8 flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">Current plan</p>
          <p className="mt-1 font-display text-2xl font-semibold capitalize">{user?.plan}</p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-white/60 bg-paper/70 px-4 py-2 text-sm font-medium text-ink backdrop-blur">
          <BoltIcon width="16" height="16" className="text-honey" /> {user?.credits ?? 0} credits
        </div>
      </div>

      <h2 className="mb-1 text-xl font-semibold">Plans</h2>
      <p className="mb-6 text-sm text-ink-500">Mock billing — switching is instant and free while in development.</p>
      {err && <p className="mb-4 rounded-xl border border-clay/30 bg-clay-100 px-4 py-3 text-sm text-clay-600">{err}</p>}

      <div className="grid gap-5 lg:grid-cols-3">
        {PLANS.map((p) => {
          const current = p.id === user?.plan;
          return (
            <div key={p.id} className={`flex flex-col rounded-xl3 border p-7 ${current ? "border-clay/40 bg-clay-100/40" : "border-line bg-paper shadow-soft"}`}>
              <div className="flex items-center gap-1.5">
                <h3 className="text-xl font-semibold">{p.name}</h3>
                {p.id === "pro" && <BoltIcon width="15" height="15" className="text-clay" />}
              </div>
              <p className="mt-2 font-display text-3xl font-semibold">{p.price}<span className="text-sm text-ink-400">/mo</span></p>
              <ul className="mt-5 flex-1 space-y-2.5 text-sm">
                {p.perks.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-ink-600"><span className="mt-0.5 text-pine"><CheckIcon width="16" height="16" /></span>{f}</li>
                ))}
              </ul>
              <button disabled={current || busy} onClick={() => choose(p.id)} className={`mt-6 w-full ${current ? "btn-ghost cursor-default justify-center" : "btn-primary"}`}>
                {busy === p.id ? <Spinner width="16" height="16" /> : current ? "Current plan" : `Switch to ${p.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
