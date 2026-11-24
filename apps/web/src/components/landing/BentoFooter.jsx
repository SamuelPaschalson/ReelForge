import { INDUSTRIES } from "./Industries.jsx";
import PlatformIcon from "../PlatformIcon.jsx";
import { ArrowRight, ArrowUpIcon, LockIcon } from "../Icons.jsx";
import { openCookieSettings } from "../CookieConsent.jsx";

const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

const PLATFORMS = [
  ["YouTube Shorts", "youtube"],
  ["TikTok", "tiktok"],
  ["Instagram Reels", "instagram"],
  ["Facebook Reels", "facebook"],
];

// [label, target, kind]: kind "section" scrolls the landing page, "route" is an app link.
const COLUMNS = [
  ["Product", [
    ["How it works", "how", "section"],
    ["Features", "features", "section"],
    ["Industries", "industries", "section"],
    ["Pricing", "pricing", "section"],
    ["FAQ", "faq", "section"],
  ]],
  ["Studio", [
    ["New project", "start", "section"],
    ["My projects", "#/projects", "route"],
    ["Publishing", "#/publishing", "route"],
    ["Channels", "#/accounts", "route"],
    ["Brand kit", "#/brand", "route"],
  ]],
  ["Legal", [
    ["Privacy Policy", "#/privacy", "route"],
    ["Terms of Service", "#/terms", "route"],
    ["Cookie settings", null, "cookies"],
  ]],
];

const TRUST = [
  ["Encrypted sign-in", <LockIcon key="l" width="13" height="13" />],
  ["Guest uploads deleted in 24h", <svg key="c" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>],
  ["Payments by Stripe", <svg key="s" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10.5h18" /></svg>],
];

function Tile({ className = "", children }) {
  return (
    <div className={`group relative overflow-hidden rounded-[1.75rem] border border-white/10 bg-white/[0.035] p-6 backdrop-blur-sm transition duration-300 hover:border-white/20 hover:bg-white/[0.05] sm:p-7 ${className}`}>
      {children}
    </div>
  );
}

function Kicker({ children }) {
  return <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-cream-100/40">{children}</p>;
}

function FooterLink({ label, target, kind }) {
  const cls = "group/link inline-flex items-center gap-1.5 py-1.5 text-[15px] font-semibold text-cream-100/70 transition hover:text-cream-50";
  const arrow = <ArrowRight width="13" height="13" className="-translate-x-1 opacity-0 transition group-hover/link:translate-x-0 group-hover/link:opacity-100" />;
  if (kind === "route") return <a href={target} className={cls}>{label}{arrow}</a>;
  const onClick = kind === "cookies" ? openCookieSettings : () => scrollTo(target);
  return <button type="button" onClick={onClick} className={cls}>{label}{arrow}</button>;
}

export default function BentoFooter() {
  const openIndustry = (id) => {
    window.dispatchEvent(new CustomEvent("reelforge:industry", { detail: id }));
    scrollTo("industries");
  };

  return (
    <footer data-scrolltop-hide className="landing-dark relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(45%_40%_at_10%_0%,rgba(108,71,255,0.28),transparent_70%),radial-gradient(35%_35%_at_95%_30%,rgba(255,45,122,0.16),transparent_70%)]" />

      <div className="wrap relative pb-10 pt-16 sm:pt-24">
        <div className="grid gap-3 sm:gap-4 lg:grid-cols-12">
          {/* Brand + CTA */}
          <Tile className="flex flex-col justify-between lg:col-span-5 lg:row-span-2">
            <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[radial-gradient(closest-side,rgba(255,45,122,0.28),transparent)] transition duration-700 group-hover:scale-110" />
            <div className="relative">
              <img src="/brand/logo-light.png" alt="ReelForge" className="h-9 w-auto sm:h-10" draggable="false" />
              <p className="mt-8 max-w-md font-hero text-3xl font-extrabold leading-[1.1] tracking-tight text-cream-50 sm:text-4xl">
                One long video in.<br /><span className="text-gradient">A month of shorts</span> out.
              </p>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-cream-100/60">
                The AI video studio for creators and teams. Find the best moments or split the whole video into parts, frame every speaker, caption it, and publish everywhere.
              </p>
            </div>
            <div className="relative mt-10">
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => scrollTo("start")} className="btn-accent px-6 py-3 text-sm">
                  Start free <ArrowRight width="16" height="16" />
                </button>
                <span className="text-xs font-semibold text-cream-100/50">No card needed</span>
              </div>
              <ul className="mt-6 flex flex-wrap gap-2">
                {TRUST.map(([label, icon]) => (
                  <li key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-cream-100/70">
                    <span className="text-[#7fd1a5]">{icon}</span>{label}
                  </li>
                ))}
              </ul>
            </div>
          </Tile>

          {/* Link columns */}
          <Tile className="lg:col-span-7">
            <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3">
              {COLUMNS.map(([title, links]) => (
                <nav key={title} aria-label={title}>
                  <Kicker>{title}</Kicker>
                  <ul className="mt-4 space-y-0.5">
                    {links.map(([label, target, kind]) => <li key={label}><FooterLink label={label} target={target} kind={kind} /></li>)}
                  </ul>
                </nav>
              ))}
            </div>
          </Tile>

          {/* Publishes to */}
          <Tile className="lg:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <Kicker>Publishes to</Kicker>
              <a href="#/accounts" className="inline-flex items-center gap-1 text-xs font-bold text-cream-100/60 transition hover:text-cream-50">Connect a channel <ArrowRight width="13" height="13" /></a>
            </div>
            <ul className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {PLATFORMS.map(([name, platform]) => (
                <li key={name} className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3 transition hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.08]">
                  <PlatformIcon platform={platform} size={32} />
                  <span className="text-sm font-bold leading-tight text-cream-100/85">{name}</span>
                </li>
              ))}
            </ul>
          </Tile>

          {/* Industries */}
          <Tile className="lg:col-span-9">
            <Kicker>Playbooks by industry</Kicker>
            <div className="mt-4 flex flex-wrap gap-2">
              {INDUSTRIES.map((x) => (
                <button key={x.id} type="button" onClick={() => openIndustry(x.id)}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-2 text-sm font-semibold text-cream-100/75 transition hover:-translate-y-0.5 hover:border-clay/60 hover:bg-clay/15 hover:text-cream-50">
                  {x.label}
                </button>
              ))}
            </div>
          </Tile>

          {/* Back to top */}
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="group relative flex min-h-[140px] items-end justify-between overflow-hidden rounded-[1.75rem] p-6 text-left text-white transition duration-300 hover:-translate-y-1 hover:shadow-[0_24px_60px_-20px_rgba(255,45,122,0.6)] lg:col-span-3"
            style={{ backgroundImage: "linear-gradient(135deg, #6C47FF 0%, #B04BFF 55%, #FF2D7A 100%)" }}>
            <span aria-hidden="true" className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full bg-white/15 blur-0 transition duration-500 group-hover:scale-125" />
            <span>
              <span className="block font-hero text-xl font-extrabold tracking-tight">Back to top</span>
              <span className="block text-sm text-white/75">Start from the beginning</span>
            </span>
            <span className="grid h-11 w-11 place-items-center rounded-full bg-white/20 ring-1 ring-white/30 transition duration-300 group-hover:-translate-y-1 group-hover:bg-white/30">
              <ArrowUpIcon width="20" height="20" />
            </span>
          </button>
        </div>

        {/* Giant wordmark */}
        <div aria-hidden="true" className="pointer-events-none mt-12 select-none overflow-hidden text-center">
          <span className="block whitespace-nowrap bg-gradient-to-b from-white/[0.16] to-transparent bg-clip-text font-hero font-extrabold leading-[0.85] tracking-[-0.06em] text-transparent" style={{ fontSize: "min(17vw, 15rem)" }}>
            ReelForge
          </span>
        </div>

        <div className="mt-2 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 text-xs text-cream-100/45 sm:flex-row">
          <p>© {new Date().getFullYear()} ReelForge. All rights reserved.</p>
          <nav aria-label="Legal" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 font-semibold">
            <a href="#/privacy" className="transition hover:text-cream-50">Privacy</a>
            <a href="#/terms" className="transition hover:text-cream-50">Terms</a>
            <button type="button" onClick={openCookieSettings} className="transition hover:text-cream-50">Cookie settings</button>
          </nav>
        </div>
      </div>
    </footer>
  );
}
