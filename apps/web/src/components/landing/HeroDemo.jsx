import { useEffect, useState } from "react";
import PlatformIcon from "../PlatformIcon.jsx";

// Shared heartbeat for the landing animations.
export function useTick(ms = 600) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    const id = setInterval(() => setT((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return t;
}

export function Speaker({ hue = "#C9C2FF", className = "" }) {
  return (
    <svg viewBox="0 0 100 120" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`sp-${hue}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={hue} stopOpacity="0.95" />
          <stop offset="1" stopColor={hue} stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="38" r="21" fill={`url(#sp-${hue})`} />
      <path d="M12 120c0-27 17-45 38-45s38 18 38 45Z" fill={`url(#sp-${hue})`} />
    </svg>
  );
}

const WAVE = Array.from({ length: 72 }, (_, i) => 18 + Math.abs(Math.sin(i * 0.7) * 46 + Math.sin(i * 1.9) * 26));
const SEGMENTS = [
  { left: 6, width: 15, score: 94 },
  { left: 37, width: 12, score: 89 },
  { left: 66, width: 14, score: 86 },
];

const CLIPS = [
  { hue: "#C9C2FF", bg: "from-[#2B1A6E] to-[#120A35]", words: ["NOBODY", "TELLS", "YOU", "THIS", "PART", "ABOUT", "GROWTH"], score: 94, platform: "YouTube", icon: "youtube" },
  { hue: "#FF7AB6", bg: "from-[#3A1450] to-[#170824]", words: ["THE", "FIRST", "THREE", "SECONDS", "DECIDE", "EVERYTHING"], score: 89, platform: "TikTok", icon: "tiktok" },
  { hue: "#FFB547", bg: "from-[#1E2266] to-[#0C0E2E]", words: ["I", "WAS", "WRONG", "ABOUT", "CONSISTENCY", "FOR", "YEARS"], score: 86, platform: "Reels", icon: "instagram" },
];

function Karaoke({ words, tick }) {
  const i = tick % words.length;
  const start = Math.floor(i / 3) * 3;
  const shown = words.slice(start, start + 3);
  return (
    <p className="flex flex-wrap justify-center gap-x-[0.3em] break-words font-hero text-[10px] font-extrabold leading-tight tracking-tight text-white [text-shadow:0_2px_0_rgba(0,0,0,0.6),0_0_8px_rgba(0,0,0,0.5)] sm:text-[12px] xl:text-[13px]">
      {shown.map((w, k) => (
        <span
          key={`${start}-${k}`}
          className={`inline-block transition-all duration-200 ${start + k === i ? "scale-110 text-honey" : ""}`}
        >
          {w}
        </span>
      ))}
    </p>
  );
}

function PublishChip({ stage, platform, icon }) {
  if (stage < 4) {
    return <span className="rounded-full bg-black/55 px-2 py-0.5 text-[9px] font-semibold text-white/80 backdrop-blur">Rendering…</span>;
  }
  if (stage < 7) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[9px] font-semibold text-white/90 backdrop-blur">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-honey" /> Uploading
      </span>
    );
  }
  return (
    <span className="inline-flex animate-rise items-center gap-1 rounded-full bg-black/60 py-0.5 pl-0.5 pr-2 text-[9px] font-bold text-white backdrop-blur">
      <PlatformIcon platform={icon} size={14} /> Posted
    </span>
  );
}

export default function HeroDemo() {
  const tick = useTick(520);
  const found = Math.min(3, Math.floor((tick % 26) / 3));

  return (
    <div className="relative">
      <div className="pointer-events-none absolute -inset-10 -z-10 animate-glow rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.45),transparent)]" />
      <div className="glass overflow-hidden p-3 shadow-[0_40px_120px_-40px_rgba(108,71,255,0.5)] sm:p-4">
        {/* window chrome */}
        <div className="mb-3 flex items-center gap-2 px-1">
          <span className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#FEBC2E]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
          <span className="ml-2 truncate text-[11px] font-medium text-cream-100/60">podcast-episode-42.mp4 · 58:14</span>
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-semibold text-cream-100/80">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-clay" />
              <span className="relative h-1.5 w-1.5 rounded-full bg-clay" />
            </span>
            {found < 3 ? "Finding moments…" : "12 clips found"}
          </span>
        </div>

        {/* source frame with tracking crop */}
        <div className="relative aspect-video overflow-hidden rounded-xl bg-gradient-to-br from-[#241656] via-[#160E3A] to-[#0B0720]">
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/50 to-transparent" />
          <div className="absolute bottom-0 left-[10%] w-[26%]"><Speaker hue="#C9C2FF" className="w-full" /></div>
          <div className="absolute bottom-0 left-[60%] w-[26%]"><Speaker hue="#FF7AB6" className="w-full" /></div>
          <div className="absolute left-[44%] top-[58%] h-[42%] w-[12%] rounded-t-lg bg-black/40" />
          {/* crop window follows the active speaker */}
          <div className="absolute inset-y-[4%] w-[30%] animate-track-pan rounded-lg border-2 border-clay shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
            <span className="absolute left-1.5 top-1.5 rounded-md bg-clay px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
              9:16 · tracking
            </span>
          </div>
        </div>

        {/* timeline */}
        <div className="relative mt-3 h-12 overflow-hidden rounded-lg bg-black/30 px-1">
          <div className="absolute inset-0 flex items-center gap-[2px] px-1">
            {WAVE.map((h, i) => (
              <span key={i} className="flex-1 rounded-full bg-cream-100/20" style={{ height: `${h}%` }} />
            ))}
          </div>
          {SEGMENTS.map((s, i) => (
            <div
              key={i}
              className={`absolute inset-y-1 rounded-md border border-clay bg-clay/25 transition-all duration-500 ${i < found ? "opacity-100" : "scale-y-50 opacity-0"}`}
              style={{ left: `${s.left}%`, width: `${s.width}%` }}
            >
              <span className="absolute -top-0 left-1 text-[9px] font-bold text-honey">{s.score}</span>
            </div>
          ))}
          <span className="absolute inset-y-0 w-0.5 animate-scan bg-honey shadow-[0_0_12px_#FFA41B]" />
        </div>

        {/* output clips */}
        <div className="mt-3 grid grid-cols-3 gap-2.5 sm:gap-3">
          {CLIPS.map((c, i) => {
            const stage = (tick + 10 - i * 3) % 18;
            return (
              <div
                key={c.platform}
                className={`relative aspect-[9/16] overflow-hidden rounded-xl bg-gradient-to-b ${c.bg} ring-1 ring-white/10 transition-all duration-500 ${i < found ? "opacity-100" : "translate-y-3 opacity-30"}`}
              >
                <div className="absolute inset-x-[8%] bottom-0"><Speaker hue={c.hue} className="w-full" /></div>
                <span className="absolute left-1.5 top-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-bold text-white backdrop-blur">Score {c.score}</span>
                <div className="absolute inset-x-1 top-[24%] text-center">
                  <Karaoke words={c.words} tick={tick + i * 2} />
                </div>
                <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/15">
                  <div className="h-full bg-clay transition-all duration-500" style={{ width: `${((tick + i * 5) % 20) * 5}%` }} />
                </div>
                <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
                  <PublishChip stage={stage} platform={c.platform} icon={c.icon} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
