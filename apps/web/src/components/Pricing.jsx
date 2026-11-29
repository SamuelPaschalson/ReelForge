import { Reveal, SplitText } from "./motion.jsx";
import { CheckIcon, ArrowRight } from "./Icons.jsx";

// Mirrors the plans in Plan & billing (apps/web/src/views/BillingView.jsx) and
// the server's PLANS (apps/api/src/auth.js).
const PLANS = [
  {
    id: "free", name: "Free", price: "$0", per: "forever", credits: 50, desktopCredits: 150, blurb: "Everything you need to start posting.",
    features: ["Face-tracked vertical clips", "Split long videos into parts", "Animated captions and hook titles", "Flash transcription", "Publish to all 4 platforms"],
    cta: "Start free",
  },
  {
    id: "creator", name: "Creator", price: "$6", per: "/ month", credits: 2000, desktopCredits: 6000, blurb: "For creators posting every day.", featured: true,
    features: ["Everything in Free", "Pro transcription (sharper)", "Brand kits and caption designer", "Scheduling to every platform", "Captions and subtitles in 25+ languages"],
    cta: "Start with Creator",
  },
  {
    id: "pro", name: "Pro", price: "$12", per: "/ month", credits: 1000, desktopCredits: 3000, blurb: "For teams and high-volume channels.",
    features: ["Everything in Creator", "Max transcription (best accuracy)", "Highest monthly allowance", "Priority processing and support"],
    cta: "Go Pro",
  },
];

export default function Pricing({ onStart }) {
  const go = (plan) => (plan === "free" ? onStart?.() : (window.location.hash = "#/billing"));
  return (
    <section id="pricing" className="wrap py-24 sm:py-32">
      <div className="mx-auto max-w-2xl text-center">
        <Reveal><p className="kicker">Pricing</p></Reveal>
        <SplitText className="h-section mt-4" text="Start free." accent="Upgrade when you grow." />
      </div>
      <Reveal className="mx-auto max-w-2xl text-center" delay={200}>
        <p className="mt-4 text-ink-500">
          No watermarks on any plan, no card to start, and you can cancel anytime.
        </p>
      </Reveal>

      <div className="mx-auto mt-12 grid max-w-6xl items-stretch gap-5 lg:grid-cols-3">
        {PLANS.map((p, i) => (
          <Reveal key={p.id} delay={i * 120} variant="pop">
            <div className={`spotlight ${p.featured ? "spotlight-dark" : ""} relative flex h-full flex-col rounded-xl3 p-8 transition duration-300 ${p.featured ? "bg-night text-cream-50 shadow-lift ring-1 ring-clay/40" : "border border-line bg-paper shadow-soft"}`}>
              {p.featured && <span className="absolute -top-3 left-8 rounded-full bg-magenta px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">Most popular</span>}
              <h3 className="font-hero text-2xl font-bold">{p.name}</h3>
              <p className={`mt-1 text-sm ${p.featured ? "text-cream-100/60" : "text-ink-500"}`}>{p.blurb}</p>
              <div className="mt-6 flex items-end gap-1.5">
                <span className="font-hero text-5xl font-extrabold tracking-tight">{p.price}</span>
                <span className={`pb-1.5 text-sm ${p.featured ? "text-cream-100/50" : "text-ink-400"}`}>{p.per}</span>
              </div>
              <p className={`mt-2 text-sm font-semibold ${p.featured ? "text-cream-100/80" : "text-ink-600"}`}>{p.credits.toLocaleString()} web credits</p>
              <p className={`mt-1 text-xs ${p.featured ? "text-cream-100/55" : "text-ink-400"}`}>Desktop app at launch: {p.desktopCredits.toLocaleString()} processing credits (3×)</p>
              <ul className="mt-7 flex-1 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className={`flex items-start gap-2.5 text-sm ${p.featured ? "text-cream-100/85" : "text-ink-600"}`}>
                    <CheckIcon width="17" height="17" className={`mt-0.5 shrink-0 ${p.featured ? "text-honey" : "text-pine"}`} /> {f}
                  </li>
                ))}
              </ul>
              <button onClick={() => go(p.id)} className={`mt-8 w-full ${p.featured ? "btn-accent" : p.id === "free" ? "btn-primary" : "btn-ghost justify-center"}`}>
                {p.cta} <ArrowRight width="17" height="17" />
              </button>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="mt-8 text-center text-xs text-ink-400">Prices in USD. Payments are processed securely by Stripe.</p>
    </section>
  );
}
