import { useCallback, useEffect, useRef, useState } from "react";
import Uploader from "../components/Uploader.jsx";
import RecentProjects from "../components/RecentProjects.jsx";
import { CountUp, Reveal, ScrollProgress, SpotlightArea, SplitText, onScrollFrame, reducedMotion, useScrollProgress } from "../components/motion.jsx";
import Pricing from "../components/Pricing.jsx";
import FAQ from "../components/FAQ.jsx";
import HeroDemo from "../components/landing/HeroDemo.jsx";
import FeatureBento from "../components/landing/FeatureBento.jsx";
import Tools from "../components/landing/Tools.jsx";
import Industries from "../components/landing/Industries.jsx";
import BentoFooter from "../components/landing/BentoFooter.jsx";
import LaunchWaitlist from "../components/landing/LaunchWaitlist.jsx";
import DesktopDownloads from "../components/landing/DesktopDownloads.jsx";
import PlatformIcon from "../components/PlatformIcon.jsx";
import { ArrowRight, CheckIcon, XIcon, UploadIcon, TargetIcon, CropIcon, ShareIcon } from "../components/Icons.jsx";

const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

const PLATFORMS = [
  ["YouTube Shorts", "youtube", "Auto-publish"],
  ["TikTok", "tiktok", "Auto-publish"],
  ["Instagram Reels", "instagram", "Auto-publish"],
  ["Facebook Reels", "facebook", "Auto-publish"],
];

const STEPS = [
  { Icon: UploadIcon, title: "Drop in a long video", body: "Upload a podcast, webinar, sermon, match or film, or paste a link." },
  { Icon: TargetIcon, title: "AI finds the moments", body: "What's said is scored for hook, payoff and pacing. Crowd noise and fast cutting count too, so videos with little talking work." },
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
  ["8", "animated caption styles"],
  ["9", "free narrator voices for movie recaps"],
  ["~17s", "to restyle a finished project*"],
  ["$0", "to start, no card needed"],
];

function Hero() {
  const textRef = useRef(null);
  const demoRef = useRef(null);
  const glowRef = useRef(null);
  useEffect(() => {
    if (reducedMotion()) return undefined;
    return onScrollFrame(() => {
      const y = Math.min(window.scrollY, 900);
      if (textRef.current) {
        textRef.current.style.transform = `translate3d(0,${y * 0.22}px,0)`;
        textRef.current.style.opacity = String(Math.max(0, 1 - y / 650));
      }
      if (demoRef.current) {
        const k = Math.min(1, y / 420); // flattens as you scroll
        demoRef.current.style.transform = `perspective(1600px) rotateX(${(1 - k) * 16}deg) rotateY(${(1 - k) * -6}deg) scale(${0.94 + k * 0.06}) translate3d(0,${y * -0.06}px,0)`;
      }
      if (glowRef.current) glowRef.current.style.transform = `translate3d(0,${y * 0.35}px,0)`;
    });
  }, []);
  return (
    <section className="landing-dark relative -mt-[65px] overflow-hidden pb-40 pt-[65px]">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div ref={glowRef} className="pointer-events-none absolute inset-0">
        <div className="absolute -left-64 -top-20 h-[48rem] w-[48rem] animate-glow rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.32),transparent)]" />
      </div>
      <div className="pointer-events-none absolute -right-56 top-40 h-[40rem] w-[40rem] animate-glow rounded-full bg-[radial-gradient(closest-side,rgba(255,45,122,0.18),transparent)]" style={{ animationDelay: "2s" }} />

      <div className="wrap relative grid items-center gap-14 pt-14 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-10">
        <div ref={textRef} className="text-center will-change-transform lg:text-left">
          <button onClick={() => scrollTo("features")} className="group inline-flex animate-fade-up items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 pl-1 pr-3 text-xs font-medium text-cream-100/80 transition hover:border-clay/50">
            <span className="rounded-full bg-magenta px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">New</span>
            Auto-publish to YouTube, TikTok, Instagram &amp; Facebook
            <ArrowRight width="13" height="13" className="transition group-hover:translate-x-0.5" />
          </button>

          <h1 className="h-hero mt-7 text-[2.7rem] leading-[0.98] text-cream-50 sm:text-7xl lg:text-[4.6rem] 2xl:text-[5.6rem]" aria-label="One long video. A month of shorts.">
            <SplitText as="span" instant delay={120} step={70} text="One long video." className="block" />
            <SplitText as="span" instant delay={400} step={70} text="A month of" accent="shorts." className="block" />
          </h1>

          <p className="mx-auto mt-6 max-w-xl animate-fade-up text-[17px] leading-relaxed text-cream-100/65 [animation-delay:650ms] lg:mx-0">
            RinDrow finds the moments worth posting, follows the speaker into vertical, adds
            animated captions, and publishes everywhere. It also turns films into narrated
            recaps and long videos into numbered parts.
          </p>

          <div className="mt-9 flex animate-fade-up flex-col items-center gap-3 [animation-delay:780ms] sm:flex-row sm:justify-center lg:justify-start">
            <button data-analytics="hero_upload" onClick={() => scrollTo("start")} className="btn-accent px-7 py-3.5 text-[15px]">
              Upload a video, it's free <ArrowRight width="18" height="18" />
            </button>
            <button data-analytics="hero_how_it_works" onClick={() => scrollTo("how")} className="btn-light px-7 py-3.5 text-[15px]">See how it works</button>
          </div>
          <button type="button" data-analytics="hero_waitlist" onClick={() => scrollTo("waitlist")} className="mt-5 text-sm font-semibold text-cream-100/65 underline decoration-white/25 underline-offset-4 transition hover:text-cream-50">Join the launch list for Creator access</button>

          <ul className="mt-8 flex animate-fade-up flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-cream-100/55 [animation-delay:900ms] lg:justify-start">
            {["Free to start", "No watermarks", "Private by default"].map((t) => (
              <li key={t} className="flex items-center gap-1.5"><CheckIcon width="15" height="15" className="text-honey" /> {t}</li>
            ))}
          </ul>
        </div>

        <div className="animate-fade-up" style={{ animationDelay: "350ms" }}>
          <div ref={demoRef} className="origin-top will-change-transform" style={{ transform: reducedMotion() ? "none" : "perspective(1600px) rotateX(16deg) rotateY(-6deg) scale(0.94)" }}>
            <HeroDemo />
          </div>
        </div>
      </div>
    </section>
  );
}

function PlatformStrip() {
  return (
    <section className="wrap py-14">
      <Reveal><p className="text-center text-xs font-semibold uppercase tracking-[0.2em] text-ink-400">Publish directly to</p></Reveal>
      <div className="mx-auto mt-6 grid max-w-5xl grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {PLATFORMS.map(([name, platform, kind], i) => (
          <Reveal key={name} delay={i * 110} variant="pop">
            <div className="spotlight group flex items-center gap-3 overflow-hidden rounded-2xl border border-line bg-paper px-4 py-3.5 shadow-soft transition hover:shadow-lift">
              <PlatformIcon platform={platform} size={42} className="transition group-hover:scale-105" />
              <div className="min-w-0">
                <p className="truncate font-display text-[15px] font-bold leading-tight">{name}</p>
                <p className="text-xs font-semibold text-clay-600">{kind}</p>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="mt-5 text-center text-xs text-ink-400">Plus export for LinkedIn, X, Snapchat Spotlight and Pinterest.</p>
    </section>
  );
}

function HowItWorks() {
  const sectionRef = useRef(null);
  const lineRef = useRef(null);
  const [active, setActive] = useState(-1);
  const apply = useCallback((p) => {
    const k = Math.min(1, Math.max(0, (p - 0.22) / 0.4));
    if (lineRef.current) lineRef.current.style.transform = `scaleX(${k})`;
    setActive(k <= 0 ? -1 : Math.min(3, Math.floor(k * 4 - 0.001)));
  }, []);
  useScrollProgress(sectionRef, apply);
  return (
    <section ref={sectionRef} id="how" className="wrap pb-24 pt-10 sm:pb-32">
      <div className="mx-auto max-w-2xl text-center">
        <Reveal><p className="kicker">How it works</p></Reveal>
        <SplitText className="h-section mt-4" text="From raw recording to" accent="posted in four steps" />
      </div>
      <div className="relative mt-14 grid gap-6 md:grid-cols-4">
        <div className="pointer-events-none absolute left-[12%] right-[12%] top-8 hidden h-[3px] overflow-hidden rounded-full bg-line md:block">
          <div ref={lineRef} className="h-full origin-left rounded-full bg-clay" style={{ transform: reducedMotion() ? "none" : "scaleX(0)" }} />
        </div>
        {STEPS.map(({ Icon, title, body }, i) => (
          <Reveal key={title} delay={i * 120} variant="pop" className="relative text-center">
            <span className={`relative mx-auto grid h-16 w-16 place-items-center rounded-2xl shadow-soft ring-1 transition-all duration-500 ${active >= i || reducedMotion() ? "bg-clay text-white ring-clay/30 shadow-clay" : "bg-paper text-clay ring-line"}`}>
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
      <div className="mx-auto max-w-2xl text-center">
        <Reveal><p className="kicker">Why teams switch</p></Reveal>
        <SplitText className="h-section mt-4" text="Stop editing clips." accent="Start posting them." />
      </div>
      <div className="mt-12 grid gap-5 md:grid-cols-2">
        <Reveal variant="left">
          <div className="spotlight h-full overflow-hidden rounded-xl3 border border-line bg-cream-50 p-8">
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
        <Reveal delay={120} variant="right">
          <div className="spotlight spotlight-dark relative h-full overflow-hidden rounded-xl3 bg-night p-8 text-cream-50 shadow-lift">
            <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.4),transparent)]" />
            <img src="/brand/logo-light.png" alt="RinDrow" className="relative h-7 w-auto" />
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
          <Reveal key={label} delay={i * 90} variant="pop" className="px-3 text-center">
            <p className="font-hero text-4xl font-extrabold tracking-tight text-ink sm:text-5xl"><CountUp value={n} /></p>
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
      <Reveal variant="zoom" duration={1100}>
        <div className="spotlight spotlight-dark relative overflow-hidden rounded-[2rem] bg-night px-8 py-20 text-center text-cream-50 shadow-lift sm:px-12">
          <div className="pointer-events-none absolute inset-0 grid-fade" />
          <div className="pointer-events-none absolute left-1/2 top-[-12rem] h-[30rem] w-[56rem] -translate-x-1/2 animate-glow rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.45),transparent)]" />
          <p className="kicker-dark relative">Ready when you are</p>
          <SplitText className="h-hero relative mx-auto mt-4 max-w-3xl text-4xl leading-[1.02] sm:text-6xl" delay={250} text="Your next 30 posts are" accent="already recorded." />
          <p className="relative mx-auto mt-5 max-w-md text-cream-100/65">Drop in a video and see what RinDrow pulls out of it. Free to start, no card needed.</p>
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

export default function LandingView({ onCreated }) {
  const [preset, setPreset] = useState(null);

  function applyPreset(industry) {
    setPreset({ ...industry.preset, _t: Date.now() }); // new object even if re-picked
    scrollTo("start");
  }

  return (
    <SpotlightArea>
      <ScrollProgress />
      <Hero />

      {/* The actual tool, overlapping the hero */}
      <section id="start" className="wrap relative z-10 -mt-28 scroll-mt-24">
        <div className="mx-auto max-w-3xl">
          <div className="rounded-[1.9rem] bg-line p-px shadow-[0_40px_80px_-40px_rgba(28,26,23,0.45)]">
            <div className="rounded-[1.85rem] bg-cream-50 p-2">
              {preset && (
                <p className="mx-3 mb-1 mt-2 flex items-center gap-2 text-xs font-medium text-clay-600">
                  <CheckIcon width="13" height="13" /> Industry setup applied. Tweak anything below.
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
      <Tools />
      <FeatureBento />
      <Industries onUsePreset={applyPreset} />
      <Compare />
      <Facts />
      <Pricing onStart={() => scrollTo("start")} />
      <FAQ />
      <LaunchWaitlist />
      <DesktopDownloads />
      <FinalCTA />
      <BentoFooter />
    </SpotlightArea>
  );
}
