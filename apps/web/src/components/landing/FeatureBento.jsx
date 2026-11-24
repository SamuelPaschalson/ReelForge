import { Reveal, SplitText } from "../motion.jsx";
import PlatformIcon from "../PlatformIcon.jsx";
import { useTick, Speaker } from "./HeroDemo.jsx";
import { CheckIcon, LockIcon, InfoIcon } from "../Icons.jsx";

function Tile({ className = "", kicker, title, body, children, delay = 0 }) {
  return (
    <Reveal delay={delay} variant="pop" className={className}>
      <div className="spotlight spotlight-dark group relative flex h-full flex-col overflow-hidden rounded-xl3 border border-white/10 bg-gradient-to-b from-night-700 to-night-800 p-6 transition duration-300 hover:border-clay/40">
        <div className="pointer-events-none absolute -right-24 -top-24 h-48 w-48 rounded-full bg-[radial-gradient(closest-side,rgba(108,71,255,0.3),transparent)] opacity-0 transition duration-500 group-hover:opacity-100" />
        <div className="relative flex flex-1 flex-col [&>*]:flex-1">{children}</div>
        <div className="relative mt-5">
          <p className="kicker-dark">{kicker}</p>
          <h3 className="mt-2 font-hero text-xl font-bold tracking-tight text-cream-50">{title}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-cream-100/60">{body}</p>
        </div>
      </div>
    </Reveal>
  );
}

function TrackingDemo() {
  return (
    <div className="relative h-full min-h-[230px] overflow-hidden rounded-2xl bg-gradient-to-br from-[#241656] to-[#0B0720] ring-1 ring-white/10">
      <div className="absolute bottom-0 w-[24%] animate-face-move" style={{ transform: "translateX(-50%)" }}>
        <Speaker hue="#C9C2FF" className="w-full" />
      </div>
      {/* crop lags the subject: deadzone + confirmed pan, never jitter */}
      <div className="absolute inset-y-[5%] w-[32%] animate-crop-follow rounded-xl border-2 border-clay shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]" style={{ transform: "translateX(-50%)" }} />
      <div className="absolute left-3 top-3 flex gap-1.5 text-[10px] font-semibold">
        <span className="rounded-full bg-black/50 px-2 py-0.5 text-cream-100/80">YuNet · 2 fps</span>
        <span className="rounded-full bg-black/50 px-2 py-0.5 text-cream-100/80">deadzone smoothing</span>
      </div>
    </div>
  );
}

const MOMENTS = [
  ["“Nobody tells you how slow the start feels”", 94],
  ["“Your first three seconds decide everything”", 89],
  ["“Two videos a week beats thirty in a month”", 82],
  ["“So… where were we?”", 31],
];

function ScoresDemo() {
  return (
    <ul className="space-y-2.5">
      {MOMENTS.map(([q, s], i) => (
        <li key={q}>
          <div className="mb-1 flex justify-between gap-2 text-[11px]">
            <span className="truncate text-cream-100/70">{q}</span>
            <span className={`font-bold tabular-nums ${s > 50 ? "text-honey" : "text-cream-100/30"}`}>{s}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full origin-left animate-bar-grow rounded-full ${s > 50 ? "bg-gradient-to-r from-clay to-honey" : "bg-white/20"}`}
              style={{ width: `${s}%`, animationDelay: `${i * 150}ms` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const STYLES = [
  { name: "Bold pop", render: (w) => <span className="font-hero text-2xl font-extrabold text-white [text-shadow:0_3px_0_#000]">{w.join(" ")}</span> },
  { name: "Karaoke", render: (w, t) => <span className="font-hero text-2xl font-extrabold text-white [text-shadow:0_3px_0_#000]">{w.map((x, i) => <span key={i} className={i === t % w.length ? "text-honey" : ""}>{x} </span>)}</span> },
  { name: "Clean lower", render: (w) => <span className="text-lg font-semibold text-white [text-shadow:0_1px_3px_#000]">{w.join(" ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}</span> },
  { name: "Boxed", render: (w) => <span className="rounded-md bg-black/80 px-2 py-1 text-base font-semibold text-white">{w.join(" ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}</span> },
];

function CaptionsDemo() {
  const t = useTick(450);
  const style = STYLES[Math.floor(t / 7) % STYLES.length];
  const words = ["THIS", "CHANGED", "EVERYTHING"];
  return (
    <div className="flex h-full flex-col items-center">
      <div className="relative mx-auto aspect-[9/16] w-full max-w-[190px] overflow-hidden rounded-[1.6rem] border-4 border-night-500 bg-gradient-to-b from-[#3A1450] to-[#170824]">
        <div className="absolute inset-x-[10%] bottom-0"><Speaker hue="#FF7AB6" className="w-full" /></div>
        <div key={style.name} className="absolute inset-x-2 top-[22%] animate-pop-in text-center leading-tight">{style.render(words, t)}</div>
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-1.5">
        {STYLES.map((s) => (
          <span key={s.name} className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${s.name === style.name ? "bg-clay text-white" : "bg-white/5 text-cream-100/50"}`}>{s.name}</span>
        ))}
      </div>
    </div>
  );
}

const QUEUE = [
  ["YouTube Shorts", "youtube"],
  ["TikTok", "tiktok"],
  ["Instagram Reels", "instagram"],
  ["Facebook Reels", "facebook"],
];

function PublishDemo() {
  const t = useTick(700);
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {QUEUE.map(([name, platform], i) => {
        const s = (t + i * 3) % 14;
        const status = s < 3 ? ["Scheduled · Tue 6pm", "text-cream-100/50"] : s < 7 ? ["Uploading…", "text-honey"] : ["Published ✓", "text-[#7fd1a5]"];
        return (
          <li key={name} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
            <PlatformIcon platform={platform} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-cream-50">{name}</span>
              <span className={`block text-[11px] font-medium ${status[1]}`}>{status[0]}</span>
            </span>
            {s >= 3 && s < 7 && <span className="h-1.5 w-10 overflow-hidden rounded-full bg-white/10"><span className="block h-full animate-stripes bg-honey" style={{ width: `${(s - 2) * 25}%` }} /></span>}
          </li>
        );
      })}
    </ul>
  );
}

const ASPECTS = [["9:16", 54, 96], ["1:1", 96, 96], ["4:5", 77, 96], ["16:9", 150, 84]];

function RestyleDemo() {
  const t = useTick(1400);
  const [label, w, h] = ASPECTS[t % ASPECTS.length];
  return (
    <div className="grid h-[120px] place-items-center">
      <div className="relative grid place-items-center overflow-hidden rounded-xl border-2 border-clay bg-gradient-to-br from-[#2B1A6E] to-[#120A35] transition-all duration-700 ease-out" style={{ width: w, height: h }}>
        <span className="font-hero text-sm font-bold text-cream-50">{label}</span>
      </div>
    </div>
  );
}

const CHECKS = ["Playable video + audio", "Audio isn't silent", "Duration matches plan", "No black frames", "Captions fit the frame"];

function QADemo() {
  const t = useTick(500);
  const n = t % (CHECKS.length + 4);
  return (
    <ul className="space-y-2">
      {CHECKS.map((c, i) => (
        <li key={c} className={`flex items-center gap-2 text-sm transition duration-300 ${i < n ? "text-cream-50" : "text-cream-100/30"}`}>
          <span className={`grid h-5 w-5 place-items-center rounded-full transition ${i < n ? "bg-pine-500 text-white" : "bg-white/10"}`}>
            {i < n && <CheckIcon width="12" height="12" />}
          </span>
          {c}
        </li>
      ))}
    </ul>
  );
}

export default function FeatureBento() {
  return (
    <section id="features" className="landing-dark relative overflow-hidden py-24 sm:py-32">
      <div className="pointer-events-none absolute inset-0 grid-fade" />
      <div className="wrap relative">
        <div className="mx-auto max-w-4xl text-center">
          <Reveal><p className="kicker-dark">The whole pipeline, automated</p></Reveal>
          <h2 className="h-section mt-4 text-cream-50" aria-label="Everything an editor does. In the time it takes to make coffee.">
            <SplitText as="span" className="block" text="Everything an editor does." />
            <SplitText as="span" className="block" delay={250} text="" accent="In the time it takes to make coffee." />
          </h2>
        </div>

        <div className="mt-14 grid auto-rows-auto gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Tile className="md:col-span-2 lg:row-span-2" kicker="Reframing" title="A virtual camera that follows the speaker"
            body="Faces are tracked through every clip. The frame holds steady, pans smoothly when someone moves, frames two people together, and cuts cleanly at scene changes. Screen recordings get a blurred-fill layout instead of a bad crop.">
            <TrackingDemo />
          </Tile>
          <Tile kicker="AI selection" title="Finds the moments that stand alone" delay={60}
            body="Every sentence-aligned window is scored for hook, completeness and pacing. Add a key and Claude re-ranks them and writes titles.">
            <ScoresDemo />
          </Tile>
          <Tile className="lg:row-span-2" kicker="Captions" title="Animated captions, burned in" delay={120}
            body="Pop-in, karaoke word highlight, clean lower-thirds or boxed subtitles, synced to every word and kept inside the safe area.">
            <CaptionsDemo />
          </Tile>
          <Tile kicker="Restyle" title="New format in seconds" delay={180}
            body="Switch aspect, captions or framing and re-render every clip without re-transcribing.">
            <RestyleDemo />
          </Tile>
          <Tile className="md:col-span-2" kicker="Auto-publish" title="One click to every platform" delay={60}
            body="Schedule or post to YouTube Shorts, TikTok, Instagram Reels and Facebook. Uploads resume after drops and never post twice.">
            <PublishDemo />
          </Tile>
          <Tile kicker="Quality gate" title="Every clip is checked" delay={120}
            body="An export isn't done because FFmpeg exited 0. Broken clips are flagged, never shipped.">
            <QADemo />
          </Tile>
          <Tile kicker="Privacy" title="Private by default" delay={180}
            body="Your videos stay yours: never shared or sold, nothing goes public until you publish, and exports ship with metadata cleaned.">
            <div className="grid h-full min-h-[110px] place-items-center">
              <span className="relative grid h-16 w-16 place-items-center rounded-2xl bg-pine-500/20 text-[#7fd1a5] ring-1 ring-[#7fd1a5]/30">
                <span className="absolute inset-0 animate-ping-soft rounded-2xl ring-2 ring-[#7fd1a5]/30" />
                <LockIcon width="28" height="28" />
              </span>
            </div>
          </Tile>
        </div>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-cream-100/40">
          <InfoIcon width="12" height="12" /> Animations above are illustrations of real features in the app.
        </p>
      </div>
    </section>
  );
}
