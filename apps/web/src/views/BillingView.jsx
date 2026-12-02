import { useEffect, useState } from "react";
import { api } from "../api.js";
import { refreshAuth } from "../auth.js";
import { CheckIcon, Spinner, ArrowUpIcon, ArrowRight } from "../components/Icons.jsx";

const MODEL_LABEL = { base: "Flash", small: "Pro", medium: "Max", "large-v3-turbo": "Max" };
const FEATURES = {
  free: ["Unlimited projects", "Face-tracked vertical clips", "Animated captions", "Flash transcription"],
  creator: ["Everything in Free", "Pro transcription (sharper)", "Brand kits & caption designer", "Scheduling to every platform"],
  pro: ["Everything in Creator", "Max transcription (best accuracy)", "Highest credit allowance", "Priority support"],
};
const PRICE = { free: "$0", creator: "$6", pro: "$12" };

export default function BillingView({ params }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const success = params?.get("success");
  const canceled = params?.get("canceled");

  useEffect(() => {
    api.billing().then(setData).catch((e) => setError(e.message));
    if (success) refreshAuth();
  }, [success]);

  async function upgrade(plan) {
    setBusy(plan);
    setError(null);
    try {
      const { url } = await api.checkout(plan);
      window.location.href = url; // Stripe Checkout
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  }

  async function manage() {
    setBusy("portal");
    try {
      const { url } = await api.billingPortal();
      window.location.href = url;
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  }

  if (!data) return <div className="grid place-items-center py-40 text-clay">{error ? <p className="text-magenta">{error}</p> : <Spinner width="30" height="30" />}</div>;
  const current = data.user.plan;
  const desktop = !!window.desktopApi?.isDesktop;
  const currentCredits = Number(desktop ? data.user.desktopCredits : data.user.credits) || 0;

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Plan & billing</h1>
          <p className="mt-1 text-ink-500">You're on the <b className="text-clay-600">{data.user.planLabel}</b> plan · {currentCredits.toLocaleString()} {desktop ? "desktop processing credits" : "web credits"}</p>
        </div>
        {data.hasCustomer && <button onClick={manage} disabled={busy === "portal"} className="btn-ghost">{busy === "portal" && <Spinner width="15" height="15" />} Manage subscription</button>}
      </div>

      {success && <p className="mb-6 flex items-center gap-2 rounded-xl border border-pine/25 bg-pine-100 px-4 py-3 text-sm font-semibold text-pine"><CheckIcon width="16" height="16" /> Payment received. Your plan updates in a moment.</p>}
      {canceled && <p className="mb-6 rounded-xl border border-line bg-cream-100 px-4 py-3 text-sm text-ink-600">Checkout canceled. You haven't been charged.</p>}
      {error && <p className="mb-6 rounded-xl border border-magenta/30 bg-magenta-100 px-4 py-3 text-sm text-magenta">{error}</p>}

      <div className="grid gap-5 lg:grid-cols-3">
        {data.plans.map((p) => {
          const isCurrent = p.id === current;
          const featured = p.id === "creator";
          return (
            <div key={p.id} className={`relative flex flex-col rounded-xl3 p-7 transition ${featured ? "bg-night text-cream-50 shadow-lift ring-1 ring-clay/40" : "card"}`}>
              {featured && <span className="absolute -top-3 left-7 rounded-full bg-magenta px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">Most popular</span>}
              <h2 className="font-display text-2xl font-bold">{p.label}</h2>
              <div className="mt-4 flex items-end gap-1.5">
                <span className="font-hero text-5xl font-extrabold tracking-tight">{PRICE[p.id]}</span>
                <span className={`pb-1.5 text-sm ${featured ? "text-cream-100/50" : "text-ink-400"}`}>{p.id === "free" ? "forever" : "/ month"}</span>
              </div>
              <p className={`mt-2 text-sm ${featured ? "text-cream-100/60" : "text-ink-500"}`}>
                {p.credits.toLocaleString()} credits · {p.models.map((m) => MODEL_LABEL[m]).join(", ")} transcription
              </p>
              <p className={`mt-1 text-xs ${featured ? "text-cream-100/55" : "text-ink-400"}`}>{Number(p.desktopCredits || p.credits * 2).toLocaleString()} desktop processing credits (2×)</p>
              <ul className="mt-6 flex-1 space-y-3">
                {FEATURES[p.id].map((f) => (
                  <li key={f} className={`flex items-start gap-2.5 text-sm ${featured ? "text-cream-100/85" : "text-ink-600"}`}>
                    <CheckIcon width="16" height="16" className={`mt-0.5 shrink-0 ${featured ? "text-honey" : "text-pine"}`} /> {f}
                  </li>
                ))}
              </ul>
              {isCurrent ? (
                <span className={`mt-7 flex items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold ${featured ? "bg-white/10 text-cream-50" : "border border-line text-ink-500"}`}>
                  <CheckIcon width="15" height="15" /> Current plan
                </span>
              ) : p.id === "free" ? (
                <span className={`mt-7 py-3 text-center text-sm ${featured ? "text-cream-100/50" : "text-ink-400"}`}>{data.hasCustomer ? "Downgrade via Manage subscription" : "Included"}</span>
              ) : data.online ? (
                <button onClick={() => upgrade(p.id)} disabled={!!busy} className={`mt-7 py-3 text-sm ${featured ? "btn-accent" : "btn-primary"}`}>
                  {busy === p.id ? <Spinner width="16" height="16" /> : <ArrowUpIcon width="15" height="15" />} Upgrade to {p.label} <ArrowRight width="15" height="15" />
                </button>
              ) : (
                <span className={`mt-7 rounded-full py-3 text-center text-sm font-semibold ${featured ? "bg-white/10 text-cream-100/70" : "border border-line text-ink-400"}`}>
                  Online payments coming soon
                </span>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-center text-xs text-ink-400">Payments are processed securely by Stripe. Cancel anytime from Manage subscription.</p>
    </div>
  );
}
