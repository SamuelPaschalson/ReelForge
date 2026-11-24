import Reveal from "./Reveal.jsx";
import {
  WaveIcon, TargetIcon, CropIcon, CaptionsIcon, BoltIcon, LockIcon,
} from "./Icons.jsx";

const FEATURES = [
  { Icon: WaveIcon, title: "Accurate transcription", body: "Local speech-to-text with word-level timing — the backbone of every clip and caption." },
  { Icon: TargetIcon, title: "Smart moment detection", body: "Each candidate is scored on hook, completeness and pacing, so you get clips that stand alone." },
  { Icon: CropIcon, title: "Face-tracked reframing", body: "Automatically crops landscape to 9:16, 4:5 or 1:1 while keeping the speaker in frame." },
  { Icon: CaptionsIcon, title: "Styled captions", body: "Word-synced, safe-area captions burned in — bold-center or clean lower-third." },
  { Icon: BoltIcon, title: "Built on a real pipeline", body: "Deterministic rendering, quality checks on every export — no black frames, no broken audio." },
  { Icon: LockIcon, title: "Local & private", body: "Processing runs on your machine. No account required, and your footage never leaves it." },
];

export default function Features() {
  return (
    <section id="features" className="wrap py-20 sm:py-28">
      <Reveal className="mx-auto max-w-2xl text-center">
        <span className="eyebrow">Why ReelForge</span>
        <h2 className="mt-5 text-3xl font-semibold leading-tight sm:text-4xl">
          The whole clip pipeline, done for you
        </h2>
        <p className="mt-4 text-ink-500">
          From a raw upload to post-ready verticals — each step is handled with the care an editor
          would give it.
        </p>
      </Reveal>

      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f, i) => (
          <Reveal key={f.title} delay={i * 60}>
            <div className="group h-full rounded-xl2 border border-line bg-paper p-6 shadow-soft transition hover:-translate-y-1 hover:shadow-lift">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-pine-100 text-pine transition group-hover:bg-clay-100 group-hover:text-clay">
                <f.Icon width="20" height="20" />
              </span>
              <h3 className="mt-4 text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-500">{f.body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
