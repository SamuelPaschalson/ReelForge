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

const PRODUCT = [
  ["How it works", "how"],
  ["Features", "features"],
  ["Industries", "industries"],
  ["Pricing", "pricing"],
  ["FAQ", "faq"],
];

const APP = [
  ["New project", "start", true],
  ["My projects", "#/projects"],
  ["Publishing queue", "#/publishing"],
  ["Connected accounts", "#/accounts"],
];

function Tile({ className = "", children }) {
  return (
    <div className={`group relative overflow-hidden rounded-[1.6rem] border border-white/10 bg-gradient-to-b from-night-700/80 to-night-800 p-5 transition sm:p-6 duration-300 hover:border-white/20 ${className}`}>
      {children}
    </div>
  );
}

function TileTitle({ children }) {
  return <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-cream-100/40">{children}</p>;
}

function LinkRow({ label, onClick, href }) {
  const cls = "group/link flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold text-cream-100/80 sm:text-[15px] transition hover:bg-white/5 hover:text-cream-50";
  const arrow = <ArrowRight width="15" height="15" className="opacity-0 transition group-hover/link:translate-x-0.5 group-hover/link:opacity-100" />;
  return href
    ? <a href={href} className={cls}>{label}{arrow}</a>
    : <button type="button" onClick={onClick} className={`${cls} w-full text-left`}>{label}{arrow}</button>;
}

export default function BentoFooter() {
  const openIndustry = (id) => {
    window.dispatchEvent(new CustomEvent("reelforge:industry", { detail: id }));
    scrollTo("industries");
  };

  return (
    <footer data-scrolltop-hide className="landing-dark relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div className="pointer-events-none absolute -left-40 top-0 h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.22),transparent)]" />

      <div className="wrap relative pb-8 pt-16 sm:pt-20">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {/* Brand tile */}
          <Tile className="col-span-2 flex flex-col justify-between lg:row-span-2">
            <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[radial-gradient(closest-side,rgba(255,45,122,0.25),transparent)] transition duration-500 group-hover:scale-110" />
            <div className="relative">
              <img src="/brand/logo-light.png" alt="ReelForge" className="h-9 w-auto sm:h-10" draggable="false" />
              <p className="mt-6 max-w-md font-hero text-2xl font-bold leading-snug tracking-tight text-cream-50 sm:text-3xl">
                One long video in. <span className="text-gradient">A month of shorts</span> out.
              </p>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-cream-100/55">
                The local AI clip studio: find the moments, frame the speaker, caption it and publish everywhere.
              </p>
            </div>
            <div className="relative mt-8 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => scrollTo("start")} className="btn-accent px-6 py-3 text-sm">
                Start free <ArrowRight width="16" height="16" />
              </button>
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-cream-100/70">
                <LockIcon width="13" height="13" className="text-[#7fd1a5]" /> Runs on your machine
              </span>
            </div>
          </Tile>

          {/* Product */}
          <Tile>
            <TileTitle>Product</TileTitle>
            <nav className="-mx-3 mt-3">
              {PRODUCT.map(([label, id]) => <LinkRow key={id} label={label} onClick={() => scrollTo(id)} />)}
            </nav>
          </Tile>

          {/* App */}
          <Tile>
            <TileTitle>App</TileTitle>
            <nav className="-mx-3 mt-3">
              {APP.map(([label, target, isSection]) => (
                isSection
                  ? <LinkRow key={label} label={label} onClick={() => scrollTo(target)} />
                  : <LinkRow key={label} label={label} href={target} />
              ))}
            </nav>
          </Tile>

          {/* Publishes to */}
          <Tile className="col-span-2">
            <div className="flex items-center justify-between gap-3">
              <TileTitle>Publishes to</TileTitle>
              <a href="#/accounts" className="text-xs font-semibold text-lavender transition hover:text-cream-50">Connect →</a>
            </div>
            <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {PLATFORMS.map(([name, platform]) => (
                <li key={name} className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 transition hover:border-white/25 hover:bg-white/[0.06]">
                  <PlatformIcon platform={platform} size={32} />
                  <span className="text-sm font-semibold leading-tight text-cream-100/85">{name}</span>
                </li>
              ))}
            </ul>
          </Tile>

          {/* Industries */}
          <Tile className="col-span-2 lg:col-span-3">
            <TileTitle>Playbooks by industry</TileTitle>
            <div className="mt-4 flex flex-wrap gap-2">
              {INDUSTRIES.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  onClick={() => openIndustry(x.id)}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-2 text-sm font-semibold text-cream-100/75 transition hover:-translate-y-0.5 hover:border-clay/60 hover:bg-clay/15 hover:text-cream-50"
                >
                  {x.label}
                </button>
              ))}
            </div>
          </Tile>

          {/* Back to top */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="group relative flex min-h-[150px] flex-col justify-between overflow-hidden rounded-[1.6rem] p-6 text-left text-white transition duration-300 hover:-translate-y-1 col-span-2 lg:col-span-1"
            style={{ backgroundImage: "linear-gradient(135deg, #6C47FF 0%, #B04BFF 50%, #FF2D7A 100%)" }}
          >
            <span className="grid h-11 w-11 place-items-center rounded-full bg-white/20 ring-1 ring-white/30 transition duration-300 group-hover:-translate-y-1 group-hover:bg-white/30">
              <ArrowUpIcon width="20" height="20" />
            </span>
            <span>
              <span className="block font-hero text-xl font-bold tracking-tight">Back to top</span>
              <span className="block text-sm text-white/75">Start again from the hero</span>
            </span>
          </button>
        </div>

        {/* Giant wordmark */}
        <div aria-hidden="true" className="pointer-events-none mt-10 select-none overflow-hidden text-center">
          <span className="block whitespace-nowrap bg-gradient-to-b from-white/[0.14] to-transparent bg-clip-text font-hero font-extrabold leading-[0.85] tracking-[-0.06em] text-transparent" style={{ fontSize: "min(17vw, 15rem)" }}>
            ReelForge
          </span>
        </div>

        <div className="mt-2 flex flex-col items-center justify-between gap-2 border-t border-white/10 pt-6 text-xs text-cream-100/40 sm:flex-row">
          <p>© {new Date().getFullYear()} ReelForge. Only publish content you have the rights to.</p>
          <p className="flex items-center gap-3">
            <span>Runs locally · Your footage, your accounts</span>
            <button type="button" onClick={openCookieSettings} className="font-semibold text-cream-100/60 underline-offset-4 hover:text-cream-50 hover:underline">Cookie settings</button>
          </p>
        </div>
      </div>
    </footer>
  );
}
