import { useState } from "react";
import Logo from "../components/Logo.jsx";
import Uploader from "../components/Uploader.jsx";
import RecentProjects from "../components/RecentProjects.jsx";
import Reveal from "../components/Reveal.jsx";
import Pricing from "../components/Pricing.jsx";
import FAQ from "../components/FAQ.jsx";
import HeroDemo from "../components/landing/HeroDemo.jsx";
import FeatureBento from "../components/landing/FeatureBento.jsx";
import Industries from "../components/landing/Industries.jsx";
import { ArrowRight, CheckIcon, XIcon, UploadIcon, SparkIcon, CropIcon, ShareIcon } from "../components/Icons.jsx";

const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

const PLATFORMS = [
  ["YouTube Shorts", "Auto-publish"],
  ["TikTok", "Auto-publish"],
  ["Instagram Reels", "Auto-publish"],
  ["Facebook Reels", "Auto-publish"],
  ["LinkedIn", "Export"],
  ["X", "Export"],
  ["Snapchat Spotlight", "Export"],
  ["Pinterest", "Export"],
];

const STEPS = [
  { Icon: UploadIcon, title: "Drop in a long video", body: "Upload a podcast, webinar, sermon or class, or paste a link." },
  { Icon: SparkIcon, title: "AI finds the moments", body: "Every full-sentence window is scored for hook, payoff and pacing. The best ones rise." },
  { Icon: CropIcon, title: "Framed, captioned, checked", body: "Faces tracked to vertical, animated captions burned in, every export quality-checked." },
  { Icon: ShareIcon, title: "Published everywhere", body: "Post or schedule to YouTube, TikTok, Instagram and Facebook in one click." },
];

const MANUAL = [
  "Scrub through hours of footage hunting for moments",
  "Keyframe a crop by hand every time someone moves",
  "Type, time and style every caption",
  "Export four versions, log in to four apps, upload four times",
];
const AUTO = [
  "AI surfaces ranked, self-contained moments",
  "A virtual camera follows faces automatically",
  "Word-synced animated captions in your style",
  "One click publishes or schedules to every platform",
];

const FACTS = [
  ["4", "platforms with one-click publishing"],
  ["4", "animated caption styles"],
  ["2 fps", "face tracking with smooth camera moves"],
  ["~17s", "to restyle a finished project*"],
  ["$0", "to run on your own machine"],
];

function Hero() {
  return (
    <section className="landing-dark relative -mt-[65px] overflow-hidden pb-40 pt-[65px]">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div className="pointer-events-none absolute -left-64 -top-20 h-[48rem] w-[48rem] animate-glow rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.32),transparent)]" />
      <div className="pointer-events-none absolute -right-56 top-40 h-[40rem] w-[40rem] animate-glow rounded-full bg-[radial-gradient(closest-side,rgba(255,45,122,0.18),transparent)]" style={{ animationDelay: "2s" }} />

      <div className="wrap relative grid items-center gap-14 pt-14 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-10">
        <div className="animate-fade-up text-center lg:text-left">
          <button onClick={() => scrollTo("features")} className="group inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 pl-1 pr-3 text-xs font-medium text-cream-100/80 transition hover:border-clay/50">
            <span className="rounded-full bg-gradient-to-r from-magenta to-honey px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">New</span>
            Auto-publish to YouTube, TikTok, Instagram &amp; Facebook
            <ArrowRight width="13" height="13" className="transition group-hover:translate-x-0.5" />
          </button>

          <h1 className="h-hero mt-7 text-[2.7rem] leading-[0.98] text-cream-50 sm:text-7xl lg:text-[4.6rem] 2xl:text-[5.6rem]">
            One long video.
            <br />
            A month of{" "}
            <span className="text-gradient">shorts.</span>
          </h1>

          <p className="mx-auto mt-6 max-w-xl text-[17px] leading-relaxed text-cream-100/65 lg:mx-0">
            ReelForge finds the moments worth posting, follows the speaker into vertical, adds
            animated captions, and publishes everywhere. All from your own machine.
          </p>

          <div className="mt-9 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
            <button onClick={() => scrollTo("start")} className="btn-accent px-7 py-3.5 text-[15px]">
              Upload a video, it's free <ArrowRight width="18" height="18" />
            </button>
            <button onClick={() => scrollTo("how")} className="btn-light px-7 py-3.5 text-[15px]">See how it works</button>
          </div>

          <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-cream-100/55 lg:justify-start">
            {["No sign-up", "No watermarks", "Footage stays on your machine"].map((t) => (
              <li key={t} className="flex items-center gap-1.5"><CheckIcon width="15" height="15" className="text-honey" /> {t}</li>
            ))}
          </ul>
        </div>

        <div className="animate-fade-up" style={{ animationDelay: "150ms" }}>
          <HeroDemo />
        </div>
      </div>
    </section>
  );
}

function PlatformStrip() {
  const row = [...PLATFORMS, ...PLATFORMS];
  return (
    <section className="py-14">
      <p className="text-center text-xs font-semibold uppercase tracking-[0.2em] text-ink-400">Made for every short-form feed</p>
      <div className="relative mt-6 overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]">
        <div className="flex w-max animate-marquee gap-12 pr-12 hover:[animation-play-state:paused]">
          {row.map(([name, kind], i) => (
            <span key={i} className="flex items-center gap-2.5 whitespace-nowrap">
              <span className="font-hero text-2xl font-bold tracking-tight text-ink-700">{name}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${kind === "Export" ? "bg-cream-200 text-ink-500" : "bg-clay-100 text-clay-600"}`}>{kind}</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="wrap pb-24 pt-10 sm:pb-32">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="kicker">How it works</p>
        <h2 className="h-section mt-4">From raw recording to posted in four steps</h2>
      </Reveal>
      <div className="relative mt-14 grid gap-6 md:grid-cols-4">
        <div className="pointer-events-none absolute left-[12%] right-[12%] top-8 hidden h-px bg-gradient-to-r from-transparent via-clay/40 to-transparent md:block" />
        {STEPS.map(({ Icon, title, body }, i) => (
          <Reveal key={title} delay={i * 90} className="relative text-center">
            <span className="relative mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-paper text-clay shadow-soft ring-1 ring-line">
              <Icon width="26" height="26" />
              <span className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-ink text-[11px] font-bold text-cream-50">{i + 1}</span>
            </span>
            <h3 className="mt-5 font-hero text-lg font-bold tracking-tight">{title}</h3>
            <p className="mx-auto mt-2 max-w-[16rem] text-sm leading-relaxed text-ink-500">{body}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Compare() {
  return (
    <section className="wrap pb-24 sm:pb-32">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="kicker">Why teams switch</p>
        <h2 className="h-section mt-4">Stop editing clips. Start posting them.</h2>
      </Reveal>
      <div className="mt-12 grid gap-5 md:grid-cols-2">
        <Reveal>
          <div className="h-full rounded-xl3 border border-line bg-cream-50 p-8">
            <p className="font-hero text-lg font-bold text-ink-500">Editing by hand</p>
            <ul className="mt-5 space-y-4">
              {MANUAL.map((m) => (
                <li key={m} className="flex gap-3 text-ink-500">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-cream-200 text-ink-400"><XIcon width="13" height="13" /></span>
                  {m}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm font-semibold text-ink-400">Hours per episode, every episode.</p>
          </div>
        </Reveal>
        <Reveal delay={90}>
          <div className="relative h-full overflow-hidden rounded-xl3 bg-night p-8 text-cream-50 shadow-lift">
            <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.4),transparent)]" />
            <img src="/brand/logo-light.png" alt="ReelForge" className="relative h-7 w-auto" />
            <ul className="relative mt-5 space-y-4">
              {AUTO.map((m) => (
                <li key={m} className="flex gap-3 text-cream-100/90">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-clay text-white"><CheckIcon width="14" height="14" /></span>
                  {m}
                </li>
              ))}
            </ul>
            <p className="relative mt-6 text-sm font-semibold text-honey">Upload, review, publish. Minutes of your time.</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Facts() {
  return (
    <section className="border-y border-line bg-paper">
      <div className="wrap grid grid-cols-2 gap-y-8 py-12 md:grid-cols-5 [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1">
        {FACTS.map(([n, label], i) => (
          <Reveal key={label} delay={i * 60} className="px-3 text-center">
            <p className="font-hero text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">{n}</p>
            <p className="mx-auto mt-2 max-w-[11rem] text-sm text-ink-500">{label}</p>
          </Reveal>
        ))}
      </div>
      <p className="wrap pb-5 text-center text-[11px] text-ink-400">*Measured re-rendering a 3-clip project on a laptop CPU, versus about 3 minutes for the first full run.</p>
    </section>
  );
}

function FinalCTA() {
  return (
    <section className="wrap pb-24">
      <Reveal>
        <div className="relative overflow-hidden rounded-[2rem] bg-night px-8 py-20 text-center text-cream-50 shadow-lift sm:px-12">
          <div className="pointer-events-none absolute inset-0 grid-fade" />
          <div className="pointer-events-none absolute left-1/2 top-[-12rem] h-[30rem] w-[56rem] -translate-x-1/2 animate-glow rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.45),transparent)]" />
          <p className="kicker-dark relative">Ready when you are</p>
          <h2 className="h-hero relative mx-auto mt-4 max-w-3xl text-4xl leading-[1.02] sm:text-6xl">
            Your next 30 posts are <span className="text-gradient">already recorded.</span>
          </h2>
          <p className="relative mx-auto mt-5 max-w-md text-cream-100/65">Drop in a video and see what ReelForge pulls out of it. Free, on your machine, no account.</p>
          <div className="relative mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button onClick={() => scrollTo("start")} className="btn-accent px-8 py-4 text-base">
              Upload a video <ArrowRight width="18" height="18" />
            </button>
            <a href="#/accounts" className="btn-light px-8 py-4 text-base">Connect your channels</a>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function Footer() {
  const cols = [
    ["Product", [["Features", () => scrollTo("features")], ["Industries", () => scrollTo("industries")], ["Pricing", () => scrollTo("pricing")], ["FAQ", () => scrollTo("faq")]]],
    ["App", [["New project", () => scrollTo("start")], ["My projects", "#/projects"], ["Publishing queue", "#/publishing"], ["Connected accounts", "#/accounts"]]],
    ["Publishes to", [["YouTube Shorts"], ["TikTok"], ["Instagram Reels"], ["Facebook Reels"]]],
  ];
  return (
    <footer className="landing-dark">
      <div className="wrap grid gap-10 py-16 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo light onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-cream-100/50">
            The local AI clip studio: find the moments, frame the speaker, caption it, publish everywhere.
          </p>
        </div>
        {cols.map(([title, links]) => (
          <div key={title}>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cream-100/40">{title}</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {links.map(([label, target]) => (
                <li key={label}>
                  {typeof target === "function" ? (
                    <button onClick={target} className="text-cream-100/70 transition hover:text-cream-50">{label}</button>
                  ) : target ? (
                    <a href={target} className="text-cream-100/70 transition hover:text-cream-50">{label}</a>
                  ) : (
                    <span className="text-cream-100/50">{label}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="wrap flex flex-col items-center justify-between gap-2 py-6 text-xs text-cream-100/40 sm:flex-row">
          <p>© {new Date().getFullYear()} ReelForge. Only publish content you have the rights to.</p>
          <p>Runs locally · Your footage, your accounts</p>
        </div>
      </div>
    </footer>
  );
}

export default function LandingView({ onCreated }) {
  const [preset, setPreset] = useState(null);

  function applyPreset(industry) {
    setPreset({ ...industry.preset, _t: Date.now() }); // new object even if re-picked
    scrollTo("start");
  }

  return (
    <div>
      <Hero />

      {/* The actual tool, overlapping the hero */}
      <section id="start" className="wrap relative z-10 -mt-28 scroll-mt-24">
        <div className="mx-auto max-w-3xl">
          <div className="rounded-[1.9rem] bg-gradient-to-b from-clay/40 via-line to-line p-px shadow-[0_40px_80px_-40px_rgba(28,26,23,0.45)]">
            <div className="rounded-[1.85rem] bg-cream-50 p-2">
              {preset && (
                <p className="mx-3 mb-1 mt-2 flex items-center gap-2 text-xs font-medium text-clay-600">
                  <SparkIcon width="13" height="13" /> Industry setup applied. Tweak anything below.
                </p>
              )}
              <Uploader onCreated={onCreated} preset={preset} />
            </div>
          </div>
        </div>
        <RecentProjects />
      </section>

      <PlatformStrip />
      <HowItWorks />
      <FeatureBento />
      <Industries onUsePreset={applyPreset} />
      <Compare />
      <Facts />
      <Pricing onStart={() => scrollTo("start")} />
      <FAQ />
      <FinalCTA />
      <Footer />
    </div>
  );
}
