import Reveal from "./Reveal.jsx";
import { CheckIcon, ArrowRight } from "./Icons.jsx";

// Honest pricing: what exists today is free and local; cloud is labelled as
// in development rather than sold.
const LOCAL = [
  "Unlimited videos, unlimited clips",
  "AI moment detection + face-tracked reframing",
  "4 animated caption styles, hook titles, progress bar, watermark",
  "9:16 · 4:5 · 1:1 · 16:9, restyle in seconds",
  "Auto-publish to YouTube, TikTok, Instagram, Facebook",
  "Scheduling, retries, no double posts",
];
const CLOUD = [
  "GPU rendering: hours of video in minutes",
  "Team workspaces and client folders",
  "Analytics pulled back from every platform",
  "Brand kits and saved presets",
];

export default function Pricing({ onStart }) {
  return (
    <section id="pricing" className="wrap py-24 sm:py-32">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="kicker">Pricing</p>
        <h2 className="h-section mt-4">Free while it runs on your machine</h2>
        <p className="mt-4 text-ink-500">
          No credits, no watermarks you didn't add, no per-minute meter. Your computer does the work, so it costs you nothing.
        </p>
      </Reveal>

      <div className="mx-auto mt-12 grid max-w-4xl items-stretch gap-5 md:grid-cols-2">
        <Reveal>
          <div className="relative flex h-full flex-col rounded-xl3 bg-night p-8 text-cream-50 shadow-lift ring-1 ring-clay/40">
            <span className="absolute -top-3 left-8 rounded-full bg-clay px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white shadow-clay">Available now</span>
            <h3 className="font-hero text-2xl font-bold">Local</h3>
            <p className="mt-1 text-sm text-cream-100/60">The full studio on your own computer.</p>
            <div className="mt-6 flex items-end gap-1.5">
              <span className="font-hero text-5xl font-extrabold tracking-tight">$0</span>
              <span className="pb-1.5 text-sm text-cream-100/50">forever</span>
            </div>
            <ul className="mt-7 flex-1 space-y-3">
              {LOCAL.map((f) => (
                <li key={f} className="flex items-start gap-2.5 text-sm text-cream-100/85">
                  <CheckIcon width="17" height="17" className="mt-0.5 shrink-0 text-honey" /> {f}
                </li>
              ))}
            </ul>
            <button onClick={onStart} className="btn-primary mt-8 w-full">Start clipping free <ArrowRight width="17" height="17" /></button>
            <p className="mt-3 text-center text-xs text-cream-100/45">
              Optional AI ranking uses your own Anthropic key, typically well under $0.01 per video with Claude Haiku.
            </p>
          </div>
        </Reveal>
        <Reveal delay={80}>
          <div className="flex h-full flex-col rounded-xl3 border border-line bg-paper p-8 shadow-soft">
            <span className="w-fit rounded-full border border-line bg-cream-100 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-ink-500">In development</span>
            <h3 className="mt-4 font-hero text-2xl font-bold">Cloud</h3>
            <p className="mt-1 text-sm text-ink-500">For teams and agencies that need speed and scale.</p>
            <div className="mt-6 flex items-end gap-1.5">
              <span className="font-hero text-5xl font-extrabold tracking-tight text-ink-400">Soon</span>
            </div>
            <ul className="mt-7 flex-1 space-y-3">
              {CLOUD.map((f) => (
                <li key={f} className="flex items-start gap-2.5 text-sm text-ink-600">
                  <CheckIcon width="17" height="17" className="mt-0.5 shrink-0 text-ink-400" /> {f}
                </li>
              ))}
            </ul>
            <button disabled className="btn-ghost mt-8 w-full cursor-not-allowed justify-center opacity-60">On the roadmap</button>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
