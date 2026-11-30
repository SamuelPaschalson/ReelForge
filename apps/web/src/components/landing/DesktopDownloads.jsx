import { useEffect, useState } from "react";
import { DownloadIcon, ArrowRight, XIcon, CheckIcon } from "../Icons.jsx";

// Hosted installer (https), or our own API's download route by default.
const configuredWindowsUrl = import.meta.env.VITE_DESKTOP_WINDOWS_URL || "";
const WINDOWS_URL = /^https:\/\//i.test(configuredWindowsUrl) ? configuredWindowsUrl : "/api/downloads/windows";

function WindowsMark() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-8 w-8 fill-current"><path d="M2 5.2 10.5 4v7.7H2V5.2Zm10-1.5L22 2v9.7H12V3.7ZM2 12.9h8.5v7.7L2 19.4v-6.5Zm10 0h10v9.7l-10-1.4v-8.3Z" /></svg>;
}

function AppleMark() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-8 w-8 fill-current"><path d="M16.8 12.8c0-2.2 1.8-3.3 1.9-3.4-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.8.8-3.5.8s-1.8-.8-3-.8c-1.6 0-3.1 1-3.9 2.4-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.7 2.5 2.9 2.4 1.1 0 1.6-.7 3-.7s1.9.7 3.1.7 2-1.2 2.8-2.4c.9-1.3 1.2-2.7 1.2-2.8-.1 0-2.5-1-2.5-4.3ZM14.5 6.2c.6-.8 1-1.9.9-3-1 .1-2.2.7-2.9 1.5-.6.7-1.1 1.8-1 2.9 1.1.1 2.3-.6 3-1.4Z" /></svg>;
}

const STEPS = [
  ["Open the installer", "Your download (RinDrow-Setup.exe) is in the Downloads folder or at the bottom or top of your browser. Click it to open."],
  ["Allow it to run", "If Windows shows \u201cWindows protected your PC\u201d, click More info, then Run anyway. This appears for new apps while our publisher certificate is being issued."],
  ["Follow the setup", "Choose who to install it for and where, then click Install. It takes about a minute."],
  ["Open RinDrow and sign in", "RinDrow opens when setup finishes. Sign in with your RinDrow account, or create one in your browser."],
];
const GET = [
  "Clip, caption and render on your own computer",
  "Your plan and credits, synced with your account",
  "Publishing to YouTube, TikTok, Instagram and Facebook",
  "Automatic updates",
];

// Shown as soon as a download starts: thanks, what you get, how to install.
function DownloadGuide({ onClose, url }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-night/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="dl-title" onClick={onClose}>
      <div className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-[1.75rem] bg-paper shadow-lift" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-full bg-white/80 text-ink-500 hover:bg-white hover:text-ink">
          <XIcon width="16" height="16" />
        </button>
        <div className="bg-night px-6 pb-6 pt-8 text-cream-50 sm:px-8">
          <img src="/brand/logo-light.png" alt="RinDrow" className="h-8 w-auto" />
          <h2 id="dl-title" className="mt-5 font-display text-2xl font-extrabold sm:text-3xl">Thanks for downloading RinDrow for Windows</h2>
          <p className="mt-2 text-sm text-cream-100/70">Your download has started. Here's how to get set up in about two minutes.</p>
        </div>
        <div className="space-y-6 px-6 py-6 sm:px-8">
          <ol className="space-y-4">
            {STEPS.map(([h, t], i) => (
              <li key={h} className="flex gap-4">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-clay font-display text-sm font-bold text-white">{i + 1}</span>
                <div><p className="font-bold text-ink">{h}</p><p className="mt-0.5 text-sm leading-relaxed text-ink-500">{t}</p></div>
              </li>
            ))}
          </ol>
          <div className="rounded-2xl border border-line bg-cream-50 p-4">
            <p className="text-sm font-bold text-ink">What you get</p>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {GET.map((g) => <li key={g} className="flex items-start gap-2 text-sm text-ink-600"><CheckIcon width="15" height="15" className="mt-0.5 shrink-0 text-pine" />{g}</li>)}
            </ul>
          </div>
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div><p className="font-bold text-ink">System requirements</p><p className="mt-1 text-ink-500">Windows 10 or 11 (64-bit), 8 GB RAM (16 GB recommended), 2 GB free disk space plus room for your videos.</p></div>
            <div><p className="font-bold text-ink">Download didn't start?</p><p className="mt-1 text-ink-500"><a href={url} className="font-semibold text-clay-600 underline-offset-2 hover:underline">Try again</a>, or check that your browser didn't block it.</p></div>
          </div>
          <button type="button" onClick={onClose} className="btn-primary w-full">Got it</button>
        </div>
      </div>
    </div>
  );
}

export default function DesktopDownloads() {
  const [guide, setGuide] = useState(false);
  return (
    <section id="desktop" className="wrap scroll-mt-24 py-12 sm:py-20">
      <div className="mx-auto max-w-6xl">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.05fr]">
          <div>
            <p className="kicker">RinDrow for desktop</p>
            <h2 className="h-section mt-4">Your whole studio, one click from your desktop.</h2>
            <p className="mt-4 leading-relaxed text-ink-500">Clip, caption, add sound and post from a fast desktop app. Sign in with your RinDrow account and your plan, brand kits and channels come with you.</p>
            <div className="mt-6 flex items-center gap-4 rounded-2xl border border-clay/20 bg-clay-100/50 p-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-clay font-display text-lg font-extrabold text-white">2×</span>
              <p className="text-sm leading-relaxed text-ink-600"><b className="text-ink">Twice the usage on desktop.</b> Every plan gets double the processing credits in the app, because the work runs on your own computer.</p>
            </div>
          </div>
          {/* two studio photos, overlapping */}
          <div className="relative mx-auto w-full max-w-xl pb-10 pr-10 sm:pb-14 sm:pr-14">
            <img src="/brand/neon-studio.jpg" alt="A creator editing with RinDrow on a laptop in a neon-lit studio" loading="lazy"
              className="w-full rounded-[1.5rem] object-cover shadow-lift" width="1200" height="900" />
            <img src="/brand/scene-studio.jpg" alt="A creator using RinDrow on a laptop" loading="lazy"
              className="absolute bottom-0 right-0 w-[46%] rounded-2xl border-4 border-cream object-cover shadow-lift" width="1200" height="900" />
          </div>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <article className="flex flex-col justify-between rounded-2xl border border-line bg-paper p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#e9e7ff] text-[#24204a]"><WindowsMark /></span><div><h3 className="font-display text-xl font-bold">Windows</h3><p className="mt-1 text-sm text-ink-500">Windows 10 and 11 · 64-bit</p></div></div>
              <span className="rounded-full bg-pine-100 px-3 py-1 text-xs font-bold text-pine">Available</span>
            </div>
            <p className="mt-6 text-sm leading-relaxed text-ink-500">Fast, smooth editing with smart layouts, captions and sound effects, then publish straight to YouTube, TikTok, Instagram and Facebook.</p>
            {WINDOWS_URL ? <a data-analytics="desktop_windows_download" data-analytics-event="download_click" className="btn-primary mt-7 w-full" href={WINDOWS_URL} download onClick={() => setTimeout(() => setGuide(true), 150)}><DownloadIcon width="17" height="17" />Download for Windows</a> : <a data-analytics="desktop_windows_waitlist" className="btn-ghost mt-7 w-full justify-center" href="#waitlist">Get Windows launch updates <ArrowRight width="16" height="16" /></a>}
          </article>
          <article className="flex flex-col justify-between rounded-2xl border border-line bg-paper p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-cream-100 text-ink"><AppleMark /></span><div><h3 className="font-display text-xl font-bold">macOS</h3><p className="mt-1 text-sm text-ink-500">Apple silicon and Intel</p></div></div>
              <span className="rounded-full bg-cream-100 px-3 py-1 text-xs font-bold text-ink-500">Coming soon</span>
            </div>
            <p className="mt-6 text-sm leading-relaxed text-ink-500">The Mac app is on its way. Join the list and we'll email you the day it's ready.</p>
            <a data-analytics="desktop_macos_waitlist" className="btn-ghost mt-7 w-full justify-center" href="#waitlist">Get launch updates <ArrowRight width="16" height="16" /></a>
          </article>
        </div>
      </div>
      {guide && WINDOWS_URL && <DownloadGuide url={WINDOWS_URL} onClose={() => setGuide(false)} />}
    </section>
  );
}
