import { useEffect, useState } from "react";
import { Reveal, SplitText } from "../motion.jsx";
import { Speaker, useTick } from "./HeroDemo.jsx";
import { ArrowRight, CheckIcon } from "../Icons.jsx";

const STYLE_LABEL = { bold_center: "Bold pop captions", karaoke: "Karaoke captions", clean_lower: "Clean lower captions", boxed: "Boxed subtitles" };

// Industry playbooks. `preset` is applied to the uploader by "Use this setup".
export const INDUSTRIES = [
  {
    id: "podcasts", label: "Podcasts",
    headline: "Turn every episode into a week of discovery clips",
    pains: ["Hour-long episodes nobody has time to scrub", "Two or three people on camera, constantly switching"],
    wins: ["Debates, hot takes and stories surfaced automatically", "Two-shot framing when hosts share the screen", "Episode → 10 clips → scheduled across platforms"],
    preset: { captionStyle: "karaoke", aspect: "9:16", n: 10, reframe: "auto", instruction: "surprising opinions, funny stories and strong disagreements", progressBar: true },
    hooks: ["WE WERE WRONG ABOUT THIS", "HE SAID WHAT?", "THE PART NOBODY CLIPS"], hue: "#C9C2FF", bg: "from-[#2B1A6E] to-[#120A35]",
  },
  {
    id: "education", label: "Coaches & educators",
    headline: "Package your expertise into bite-size lessons",
    pains: ["Courses and lives full of gold nobody rewatches", "Long explanations that need a sharp opener"],
    wins: ["Frameworks and actionable tips pulled out as standalone lessons", "Hook titles that promise the takeaway", "Consistent branded captions + watermark"],
    preset: { captionStyle: "bold_center", aspect: "9:16", n: 8, reframe: "auto", instruction: "actionable tips, frameworks and clear step-by-step advice", progressBar: true },
    hooks: ["THE 3-STEP FRAMEWORK", "STOP DOING THIS", "HERE'S THE FIX"], hue: "#FF7AB6", bg: "from-[#3A1450] to-[#170824]",
  },
  {
    id: "agencies", label: "Marketing agencies",
    headline: "Deliver more client content without more editors",
    pains: ["Every client wants daily shorts", "Editing hours eat the retainer margin"],
    wins: ["Batch a client's long-form into a month of posts", "Client handle as watermark, their caption style", "Connect each client's accounts and schedule"],
    preset: { captionStyle: "clean_lower", aspect: "9:16", n: 12, reframe: "auto", instruction: "customer wins, product benefits and quotable founder moments", progressBar: false },
    hooks: ["HOW WE 3X'D DEMOS", "THE OFFER THAT WORKED", "FOUNDER STORY"], hue: "#FFB547", bg: "from-[#1E2266] to-[#0C0E2E]",
  },
  {
    id: "churches", label: "Churches & ministries",
    headline: "Carry Sunday's message through the whole week",
    pains: ["Sermons are long, attention spans are short", "Small media teams, big volunteer turnover"],
    wins: ["Key scripture and moments of encouragement found for you", "Readable boxed subtitles for every age group", "Midweek posts scheduled in one sitting"],
    preset: { captionStyle: "boxed", aspect: "9:16", n: 6, reframe: "auto", instruction: "encouraging moments, key scripture and memorable illustrations", progressBar: false },
    hooks: ["YOU ARE NOT FORGOTTEN", "WHAT FAITH REALLY MEANS", "A WORD FOR THIS WEEK"], hue: "#C9B8F0", bg: "from-[#251f38] to-[#110e1b]",
  },
  {
    id: "saas", label: "SaaS & webinars",
    headline: "Make webinars and demos work for months",
    pains: ["Webinars die after the live session", "Screen shares wreck vertical crops"],
    wins: ["Customer pain points and product insights clipped automatically", "Screen recordings kept whole with blurred-fill framing", "Square 1:1 for LinkedIn feeds"],
    preset: { captionStyle: "clean_lower", aspect: "1:1", n: 8, reframe: "auto", instruction: "customer pain points, product insights and clear explanations", progressBar: true },
    hooks: ["WHY TEAMS SWITCH", "THE METRIC THAT MATTERS", "LIVE DEMO MOMENT"], hue: "#8FB8F5", bg: "from-[#16233a] to-[#0b111c]",
  },
  {
    id: "realestate", label: "Real estate",
    headline: "Be the local market voice on every feed",
    pains: ["Market updates are long, buyers scroll fast", "No time to edit between showings"],
    wins: ["Market stats and buyer tips turned into short explainers", "4:5 for Instagram feed, 9:16 for Reels", "Weekly posting schedule set once"],
    preset: { captionStyle: "bold_center", aspect: "4:5", n: 6, reframe: "auto", instruction: "market updates, buyer and seller tips, neighbourhood highlights", progressBar: false },
    hooks: ["RATES JUST CHANGED", "FIRST-TIME BUYER MISTAKE", "THIS STREET IS HOT"], hue: "#F0B28C", bg: "from-[#3a2418] to-[#1b110c]",
  },
  {
    id: "fitness", label: "Fitness & sports",
    headline: "Coaching cues and hype moments, clipped on autopilot",
    pains: ["Movement makes static crops miss the action", "Great cues buried in long sessions"],
    wins: ["Face tracking that follows the coach as they move", "Karaoke captions for watch-without-sound viewers", "Daily posts from one recorded session"],
    preset: { captionStyle: "karaoke", aspect: "9:16", n: 10, reframe: "crop", instruction: "coaching cues, motivation and common form mistakes", progressBar: true },
    hooks: ["FIX YOUR FORM", "ONE MORE REP", "THE MISTAKE EVERYONE MAKES"], hue: "#9EE0B8", bg: "from-[#143223] to-[#0a1811]",
  },
  {
    id: "media", label: "News & commentary",
    headline: "Get the quote out while it's still news",
    pains: ["Speed matters more than polish", "Long shows, one headline moment"],
    wins: ["Headline-worthy quotes found in minutes", "Boxed subtitles readable over any footage", "Publish to every platform at once"],
    preset: { captionStyle: "boxed", aspect: "9:16", n: 8, reframe: "auto", instruction: "headline-worthy quotes, strong claims and breaking points", progressBar: false },
    hooks: ["“THIS CHANGES EVERYTHING”", "THE KEY QUOTE", "WHAT THEY DIDN'T SAY"], hue: "#F29B8E", bg: "from-[#3a1a18] to-[#1b0c0b]",
  },
];

function ClipMock({ hook, hue, bg, i }) {
  const t = useTick(900);
  const words = hook.split(" ");
  const active = (t + i) % words.length;
  return (
    <div className={`relative aspect-[9/16] overflow-hidden rounded-2xl bg-gradient-to-b ${bg} shadow-lift ring-1 ring-black/10 ${i === 1 ? "md:-translate-y-6" : ""}`}>
      <div className="absolute inset-x-[10%] bottom-0"><Speaker hue={hue} className="w-full" /></div>
      <span className="absolute left-2 top-2 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur">Score {94 - i * 4}</span>
      <p className="absolute inset-x-2 top-[26%] text-center font-hero text-[13px] font-extrabold leading-tight text-white [text-shadow:0_2px_0_rgba(0,0,0,0.7)]">
        {words.map((w, k) => <span key={k} className={`transition-colors ${k === active ? "text-honey" : ""}`}>{w} </span>)}
      </p>
    </div>
  );
}

export default function Industries({ onUsePreset }) {
  const [active, setActive] = useState(INDUSTRIES[0].id);

  // Other parts of the page (e.g. the footer) can open a specific playbook.
  useEffect(() => {
    const on = (e) => INDUSTRIES.some((x) => x.id === e.detail) && setActive(e.detail);
    window.addEventListener("reelforge:industry", on);
    return () => window.removeEventListener("reelforge:industry", on);
  }, []);
  const ind = INDUSTRIES.find((x) => x.id === active);

  return (
    <section id="industries" className="wrap py-24 sm:py-32">
      <div className="mx-auto max-w-4xl text-center">
        <Reveal><p className="kicker">Built for your industry</p></Reveal>
        <SplitText className="h-section mt-4" text="A playbook for" accent="whatever you record" />
        <Reveal delay={200}>
          <p className="mx-auto mt-4 max-w-xl text-ink-500">
            Pick your field. We'll set the caption style, format and AI brief that fit it. One click and it's loaded into the uploader.
          </p>
        </Reveal>
      </div>

      <Reveal delay={60}>
        <div className="mt-10 flex flex-wrap justify-center gap-2" role="tablist">
          {INDUSTRIES.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={x.id === active}
              onClick={() => setActive(x.id)}
              className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                x.id === active ? "border-ink bg-ink text-cream-50 shadow-soft" : "border-line bg-paper text-ink-600 hover:border-ink-400/50 hover:text-ink"
              }`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </Reveal>

      <div key={ind.id} className="mt-10 grid animate-fade-up items-center gap-10 rounded-xl3 border border-line bg-paper p-6 shadow-soft sm:p-10 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <h3 className="font-hero text-3xl font-bold leading-tight tracking-tight">{ind.headline}</h3>
          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            <div>
              <p className="label">The problem</p>
              <ul className="space-y-2 text-sm text-ink-600">
                {ind.pains.map((p) => <li key={p} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-clay" />{p}</li>)}
              </ul>
            </div>
            <div>
              <p className="label">What you get</p>
              <ul className="space-y-2 text-sm text-ink-600">
                {ind.wins.map((w) => <li key={w} className="flex gap-2"><CheckIcon width="16" height="16" className="mt-0.5 shrink-0 text-pine" />{w}</li>)}
              </ul>
            </div>
          </div>
          <div className="mt-7 rounded-xl2 border border-line bg-cream-50 p-4">
            <p className="label">Recommended setup</p>
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <span className="rounded-full bg-ink px-3 py-1 text-cream-50">{ind.preset.aspect}</span>
              <span className="rounded-full bg-clay-100 px-3 py-1 text-clay-600">{STYLE_LABEL[ind.preset.captionStyle]}</span>
              <span className="rounded-full bg-pine-100 px-3 py-1 text-pine">{ind.preset.n} clips</span>
              {ind.preset.progressBar && <span className="rounded-full bg-cream-200 px-3 py-1 text-ink-600">Progress bar</span>}
            </div>
            <p className="mt-3 text-sm text-ink-500"><span className="font-semibold text-ink">AI brief:</span> “{ind.preset.instruction}”</p>
          </div>
          <button onClick={() => onUsePreset(ind)} className="btn-primary mt-7">
            Use this setup <ArrowRight width="18" height="18" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          {ind.hooks.map((h, i) => <ClipMock key={h} hook={h} hue={ind.hue} bg={ind.bg} i={i} />)}
          <p className="col-span-3 text-center text-xs text-ink-400">Example hooks for {ind.label.toLowerCase()}</p>
        </div>
      </div>
    </section>
  );
}
