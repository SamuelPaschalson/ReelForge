import { useState } from "react";
import Reveal from "./Reveal.jsx";
import { ChevronDown } from "./Icons.jsx";

const ITEMS = [
  {
    q: "What kind of videos work best?",
    a: "Anything with clear speech: podcasts, interviews, talking heads, sermons, webinars, courses, vlogs. Screen recordings work too (the whole frame is kept over a blurred fill), and audio-only files become audiogram clips with a live waveform. A video with no speech won't produce clips.",
  },
  {
    q: "How long does it take?",
    a: "It runs on your CPU. Transcription is the slow part and scales with video length and the quality setting; rendering takes seconds per clip. In our tests a 90-second video went from upload to finished clips in about 3 minutes on a laptop, and restyling existing clips took about 17 seconds. You can close the tab while it works.",
  },
  {
    q: "Do I need an account?",
    a: "No. Everything runs on your machine and every clip downloads without signing in. You only connect accounts when you want ReelForge to post for you.",
  },
  {
    q: "How does it decide which moments to clip?",
    a: "Every window that starts and ends on a full sentence is scored for hook strength, completeness, pacing and clean boundaries. With an Anthropic API key, Claude reviews a diverse shortlist, scores it, and writes titles, captions and hashtags. You can also give it a brief like \"funny moments\" or \"money advice\".",
  },
  {
    q: "Can it post for me?",
    a: "Yes: YouTube Shorts, TikTok, Instagram Reels and Facebook Reels, now or on a schedule. Uploads resume after network drops and are de-duplicated, so a retry never posts the same clip twice. Each platform needs a free developer app the first time (the README walks through it). YouTube keeps uploads private until Google approves the app, and TikTok direct posts are private until TikTok's audit, so 'send to drafts' works for everyone.",
  },
  {
    q: "Is my footage private?",
    a: "Yes. Transcription and rendering happen on your machine and the original is never modified or uploaded. A clip only leaves when you publish it to an account you connected. If you enable AI ranking, only short transcript excerpts are sent to Claude, never video.",
  },
];

function Item({ q, a }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-line">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-4 py-5 text-left"
      >
        <span className="text-[15px] font-medium text-ink">{q}</span>
        <span className={`shrink-0 text-ink-400 transition-transform duration-300 ${open ? "rotate-180" : ""}`}>
          <ChevronDown width="20" height="20" />
        </span>
      </button>
      <div
        className="grid transition-all duration-300 ease-out"
        style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
      >
        <div className="overflow-hidden">
          <p className="pb-5 pr-10 text-sm leading-relaxed text-ink-500">{a}</p>
        </div>
      </div>
    </div>
  );
}

export default function FAQ() {
  return (
    <section id="faq" className="wrap py-20 sm:py-28">
      <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <Reveal>
          <p className="kicker">FAQ</p>
          <h2 className="h-section mt-4">
            Questions,<br className="hidden sm:block" /> answered
          </h2>
          <p className="mt-4 text-ink-500">
            Everything you need to know before your first clip.
          </p>
        </Reveal>
        <Reveal delay={80}>
          <div className="rounded-xl2 border border-line bg-paper px-6 shadow-soft">
            {ITEMS.map((it) => <Item key={it.q} {...it} />)}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
