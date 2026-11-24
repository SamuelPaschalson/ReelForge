import { useRef } from "react";
import Uploader from "../components/Uploader.jsx";
import ProductPreview from "../components/ProductPreview.jsx";
import Features from "../components/Features.jsx";
import Pricing from "../components/Pricing.jsx";
import FAQ from "../components/FAQ.jsx";
import Reveal from "../components/Reveal.jsx";
import { SparkIcon, ArrowRight } from "../components/Icons.jsx";

const STEPS = [
  ["Upload or paste a link", "Drop a long video — a podcast, interview or talk — or paste a URL."],
  ["We find the moments", "Transcription + scoring surface the clips that actually stand on their own."],
  ["Download post-ready clips", "Reframed to vertical, captioned, and ranked by how well they'll perform."],
];

export default function LandingView({ onCreate, submitting, error, plan, onUpgrade }) {
  const topRef = useRef(null);
  const scrollTop = () =>
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div>
      {/* Hero */}
      <section id="top" ref={topRef} className="wrap pt-14 sm:pt-20">
        <div className="mx-auto max-w-3xl text-center animate-fade-up">
          <span className="eyebrow">
            <SparkIcon width="13" height="13" className="text-clay" /> AI clip studio
          </span>
          <h1 className="mx-auto mt-6 max-w-3xl text-[2.6rem] font-semibold leading-[1.04] sm:text-6xl">
            Long videos in.<br />
            <span className="text-clay">Clips worth watching</span> out.
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed text-ink-500 sm:text-base">
            ReelForge turns podcasts, interviews and talks into short, captioned verticals —
            automatically finding the best moments and framing them for Reels, Shorts and TikTok.
          </p>
        </div>

        <div className="mx-auto mt-10 max-w-2xl animate-fade-up" style={{ animationDelay: "120ms" }}>
          <Uploader onCreate={onCreate} submitting={submitting} error={error} plan={plan} onUpgrade={onUpgrade} />
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-ink-400">
          <span>Made for</span>
          {["TikTok", "Instagram Reels", "YouTube Shorts", "LinkedIn"].map((p) => (
            <span key={p} className="text-ink-600">{p}</span>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="wrap py-20 sm:py-28">
        <Reveal className="mx-auto max-w-2xl text-center">
          <span className="eyebrow">How it works</span>
          <h2 className="mt-5 text-3xl font-semibold leading-tight sm:text-4xl">
            Three steps, no editing required
          </h2>
        </Reveal>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {STEPS.map(([title, body], i) => (
            <Reveal key={title} delay={i * 80}>
              <div className="relative h-full rounded-xl2 border border-line bg-paper p-6 shadow-soft">
                <span className="font-display text-5xl font-semibold text-cream-200">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="mt-3 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">{body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Showcase */}
      <section className="wrap pb-6">
        <Reveal className="mx-auto mb-12 max-w-2xl text-center">
          <span className="eyebrow">The output</span>
          <h2 className="mt-5 text-3xl font-semibold leading-tight sm:text-4xl">
            One upload, a week of content
          </h2>
          <p className="mt-4 text-ink-500">
            Every clip comes framed, captioned and scored — so you post the best ones first.
          </p>
        </Reveal>
        <Reveal delay={60}><ProductPreview /></Reveal>
      </section>

      <Features />
      <Pricing onStart={scrollTop} />
      <FAQ />

      {/* Final CTA */}
      <section className="wrap pb-24">
        <Reveal>
          <div className="overflow-hidden rounded-xl3 bg-ink px-8 py-14 text-center text-cream-50 shadow-lift sm:px-12">
            <h2 className="mx-auto max-w-xl text-3xl font-semibold leading-tight sm:text-4xl">
              Ready to forge your first clips?
            </h2>
            <p className="mx-auto mt-4 max-w-md text-cream-100/70">
              Drop a video and see what ReelForge pulls out of it — free, local, no account.
            </p>
            <button onClick={scrollTop} className="btn-primary mx-auto mt-8">
              Upload a video <ArrowRight width="18" height="18" />
            </button>
          </div>
        </Reveal>
      </section>
    </div>
  );
}
