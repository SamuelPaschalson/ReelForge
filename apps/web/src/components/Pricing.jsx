import Reveal from "./Reveal.jsx";
import { CheckIcon, ArrowRight } from "./Icons.jsx";

const PLANS = [
  {
    name: "Free", price: "$0", cadence: "forever",
    blurb: "Try the full pipeline on your own machine.",
    features: ["Unlimited local processing", "9:16 · 4:5 · 1:1 · 16:9", "Burned-in captions", "Download every clip"],
    cta: "Start clipping", highlight: false,
  },
  {
    name: "Creator", price: "$19", cadence: "/mo",
    blurb: "For creators shipping shorts every week.",
    features: ["Everything in Free", "Cloud rendering & faster models", "LLM-ranked clip selection", "Brand & caption presets", "Priority processing"],
    cta: "Go Creator", highlight: true,
  },
  {
    name: "Pro", price: "$39", cadence: "/mo",
    blurb: "For teams and multi-channel operators.",
    features: ["Everything in Creator", "Team workspaces", "Scheduled publishing", "Analytics & performance", "API access"],
    cta: "Go Pro", highlight: false,
  },
];

export default function Pricing({ onStart }) {
  return (
    <section id="pricing" className="wrap py-20 sm:py-28">
      <Reveal className="mx-auto max-w-2xl text-center">
        <span className="eyebrow">Pricing</span>
        <h2 className="mt-5 text-3xl font-semibold leading-tight sm:text-4xl">
          Start free. Upgrade when you scale.
        </h2>
        <p className="mt-4 text-ink-500">
          The local engine is free to run. Paid plans add cloud speed, smarter selection and
          publishing — pay for the heavy lifting, not for clicking around.
        </p>
      </Reveal>

      <div className="mt-12 grid items-start gap-5 lg:grid-cols-3">
        {PLANS.map((p, i) => (
          <Reveal key={p.name} delay={i * 80}>
            <div
              className={`relative flex h-full flex-col rounded-xl3 border p-7 transition hover:-translate-y-1 ${
                p.highlight
                  ? "border-clay/40 bg-ink text-cream-50 shadow-lift"
                  : "border-line bg-paper shadow-soft"
              }`}
            >
              {p.highlight && (
                <span className="absolute -top-3 left-7 rounded-full bg-clay px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white shadow-clay">
                  Most popular
                </span>
              )}
              <h3 className={`text-xl font-semibold ${p.highlight ? "text-cream-50" : ""}`}>{p.name}</h3>
              <p className={`mt-1 text-sm ${p.highlight ? "text-cream-100/70" : "text-ink-500"}`}>{p.blurb}</p>
              <div className="mt-5 flex items-end gap-1">
                <span className="font-display text-4xl font-semibold">{p.price}</span>
                <span className={`pb-1 text-sm ${p.highlight ? "text-cream-100/60" : "text-ink-400"}`}>{p.cadence}</span>
              </div>
              <ul className="mt-6 flex-1 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm">
                    <span className={`mt-0.5 ${p.highlight ? "text-clay-300" : "text-pine"}`}>
                      <CheckIcon width="17" height="17" />
                    </span>
                    <span className={p.highlight ? "text-cream-100/90" : "text-ink-600"}>{f}</span>
                  </li>
                ))}
              </ul>
              <button
                onClick={onStart}
                className={`mt-7 ${p.highlight ? "btn-primary" : "btn-ghost justify-center"} w-full`}
              >
                {p.cta} <ArrowRight width="17" height="17" />
              </button>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="mt-6 text-center text-xs text-ink-400">Prices are indicative while the product is in active development.</p>
    </section>
  );
}
