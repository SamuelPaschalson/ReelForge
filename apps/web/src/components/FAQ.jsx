import { useState } from "react";
import Reveal from "./Reveal.jsx";
import { ChevronDown } from "./Icons.jsx";

const ITEMS = [
  {
    q: "What kind of videos work best?",
    a: "Anything with clear spoken content — podcasts, interviews, talking-head videos, webinars, vlogs. ReelForge is transcript-driven, so a video with no speech won't produce clips.",
  },
  {
    q: "Do I need to create an account?",
    a: "No. The local engine runs on your machine and every clip is downloadable without signing in. Accounts come into play only for cloud features and publishing on paid plans.",
  },
  {
    q: "How does it decide which moments to clip?",
    a: "Each candidate window is snapped to sentence boundaries and scored on hook strength, completeness, pacing and speech density. With an API key, a language model re-ranks the top candidates for even sharper selection.",
  },
  {
    q: "Which aspect ratios and platforms are supported?",
    a: "Export to 9:16 (Reels, Shorts, TikTok), 4:5, 1:1 or 16:9. Clips are reframed with face tracking and captions burned in, ready to post.",
  },
  {
    q: "Is my footage private?",
    a: "Yes. Processing happens locally and your original video never leaves your machine unless you explicitly opt into cloud rendering.",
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
          <span className="eyebrow">FAQ</span>
          <h2 className="mt-5 text-3xl font-semibold leading-tight sm:text-4xl">
            Questions,<br className="hidden sm:block" /> answered
          </h2>
          <p className="mt-4 text-ink-500">
            Everything you need to know before your first clip. Still curious? The engine is open
            and documented.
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
