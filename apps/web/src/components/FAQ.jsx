import { useState } from "react";
import { Reveal, SplitText } from "./motion.jsx";
import { ChevronDown } from "./Icons.jsx";

const ITEMS = [
  {
    q: "What kind of videos work best?",
    a: "Anything with clear speech: podcasts, interviews, talking heads, sermons, webinars, courses, vlogs. Screen recordings work too (the whole frame is kept over a blurred fill), and audio-only files become audiogram clips with a live waveform. A video with no speech won't produce clips.",
  },
  {
    q: "How long does it take?",
    a: "Most videos are ready in a few minutes. Time grows with video length and the transcription quality you pick, and restyling finished clips takes seconds. You'll see live progress the whole way, and you can close the tab: we'll keep working.",
  },
  {
    q: "Do I need an account?",
    a: "Not to try it. Upload a video as a guest and preview every clip. Create a free account to download, publish and keep your projects (guest projects are deleted after 24 hours).",
  },
  {
    q: "How does it decide which moments to clip?",
    a: "Every window that starts and ends on a full sentence is scored for hook strength, completeness, pacing and clean boundaries. Our AI then reviews a diverse shortlist, scores it, and writes titles, captions and hashtags. You can also give it a brief like \"funny moments\" or \"money advice\".",
  },
  {
    q: "Can it post for me?",
    a: "Yes: YouTube Shorts, TikTok, Instagram Reels and Facebook Reels, now or on a schedule. Connect a channel once with a click. Uploads resume after network drops and are de-duplicated, so a retry never posts the same clip twice. For TikTok you can also send clips to your drafts to finish in the app.",
  },
  {
    q: "Is my footage private?",
    a: "Yes. Your videos are processed on our secure infrastructure, never shared or sold, and never public until you publish them. Guest uploads are deleted after 24 hours, and you can delete any project or your whole account at any time. Our AI only ever sees short transcript excerpts, never your video. Exports have their metadata cleaned by default. See our Privacy Policy for the details.",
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
        <Reveal variant="left">
          <p className="kicker">FAQ</p>
          <SplitText className="h-section mt-4" text="Questions," accent="answered" />
          <p className="mt-4 text-ink-500">
            Everything you need to know before your first clip.
          </p>
        </Reveal>
        <Reveal delay={120} variant="right">
          <div className="rounded-xl2 border border-line bg-paper px-6 shadow-soft">
            {ITEMS.map((it) => <Item key={it.q} {...it} />)}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
