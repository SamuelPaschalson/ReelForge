import { Reveal, SplitText } from "../motion.jsx";
import { ArrowRight } from "../Icons.jsx";

// One upload, three kinds of output. Each card shows what happens to the video as a
// small diagram (the long source bar on top, what comes out below), one concrete example,
// and a link straight to that tool.

function SourceBar({ children }) {
  return (
    <div className="relative h-7 overflow-hidden rounded-md bg-ink/10">
      <div className="absolute inset-y-0 left-0 right-0 bg-[repeating-linear-gradient(90deg,transparent_0_14px,rgba(28,26,23,0.07)_14px_15px)]" />
      {children}
    </div>
  );
}

function ClipsDiagram() {
  const spots = [[8, 9], [31, 7], [55, 10], [80, 8]];
  return (
    <div>
      <SourceBar>{spots.map(([l, w]) => <span key={l} className="absolute inset-y-1 rounded bg-clay" style={{ left: `${l}%`, width: `${w}%` }} />)}</SourceBar>
      <div className="mt-3 flex justify-center gap-2">
        {spots.map(([l], i) => (
          <span key={l} className="relative h-20 w-11 rounded-lg bg-night shadow-soft">
            <span className="absolute inset-x-1.5 bottom-2 h-1.5 rounded-full bg-white/80" />
            <span className="absolute left-1 top-1 rounded bg-clay px-1 text-[9px] font-bold text-white">{[92, 88, 81, 77][i]}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function RecapDiagram() {
  const marks = Array.from({ length: 18 }, (_, i) => 3 + i * 5.3);
  return (
    <div>
      <SourceBar>{marks.map((l) => <span key={l} className="absolute inset-y-1.5 w-[2.2%] rounded-sm bg-clay-500" style={{ left: `${l}%` }} />)}</SourceBar>
      <div className="mx-auto mt-3 h-20 max-w-[15rem] rounded-lg bg-night p-2 shadow-soft">
        <div className="flex h-full items-end gap-[2px]">
          {Array.from({ length: 40 }, (_, i) => {
            const film = i >= 22 && i < 28;
            return <span key={i} className={`flex-1 rounded-sm ${film ? "bg-honey" : "bg-lavender/70"}`} style={{ height: `${film ? 70 : 25 + ((i * 37) % 55)}%` }} />;
          })}
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] text-ink-400"><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-lavender" />narrator <span className="ml-2 mr-1 inline-block h-2 w-2 rounded-sm bg-honey" />the film's own line</p>
    </div>
  );
}

function PartsDiagram() {
  return (
    <div>
      <SourceBar>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className="absolute inset-y-1 grid place-items-center rounded bg-ink/10 text-[11px] font-bold text-ink-600" style={{ left: `calc(${(n - 1) * 20}% + 2px)`, width: "calc(20% - 4px)" }}>{n}</span>
        ))}
      </SourceBar>
      <div className="mt-3 flex justify-center gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className="relative h-20 w-10 rounded-lg bg-night shadow-soft">
            <span className="absolute inset-x-1 top-1.5 rounded bg-white/90 py-0.5 text-center text-[8px] font-extrabold text-ink">Part {n}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

const TOOLS = [
  {
    id: "clips", name: "Best clips", Diagram: ClipsDiagram,
    what: "Finds the moments worth posting, frames them vertical and adds captions. Every clip comes with its score and the reason it was picked.",
    example: "A 90-minute podcast becomes 10 clips of 20 to 60 seconds.",
    also: "Little talking? Sports, music and gameplay work too: moments are found from crowd noise, impacts and fast cutting.",
    extras: ["Hook opener", "Pace tightener", "Edit intensity", "Split-screen speakers"],
    cta: "Find the best clips",
  },
  {
    id: "recap", name: "Movie recap", Diagram: RecapDiagram,
    what: "A narrated recap with commentary in the style you pick: dramatic, funny, explained or fast. The narrator steps back for the film's best lines.",
    example: "A 2-hour film becomes a 10-minute recap, then numbered Shorts in one click.",
    also: "Nine free narrator voices, or your own ElevenLabs voices with your key. The script is written by your connected AI.",
    extras: ["4 styles", "No-spoiler mode", "Film moments", "Make Shorts"],
    cta: "Make a recap",
  },
  {
    id: "parts", name: "Split into parts", Diagram: PartsDiagram,
    what: "The whole video in order as Part 1, Part 2, Part 3, each cut on a pause or a scene change and numbered on screen.",
    example: "A 40-minute episode becomes 8 parts of about 5 minutes.",
    also: "Part lengths match each platform's limits, so nothing gets cut off when you post.",
    extras: ["Any part length", "Part numbers", "Captions"],
    cta: "Split a video",
  },
];

export default function Tools() {
  return (
    <section id="tools" className="wrap pb-24 sm:pb-32">
      <div className="mx-auto max-w-2xl text-center">
        <Reveal><p className="kicker">One upload</p></Reveal>
        <SplitText className="h-section mt-4" text="Three kinds of video" accent="from the same file" />
      </div>
      <div className="mt-12 grid gap-5 lg:grid-cols-3">
        {TOOLS.map(({ id, name, Diagram, what, example, also, extras, cta }, i) => (
          <Reveal key={id} delay={i * 110} variant="pop">
            <div className="flex h-full flex-col rounded-xl3 border border-line bg-paper p-6 shadow-soft">
              <div className="flex h-44 flex-col justify-center rounded-2xl bg-cream-100 p-4"><Diagram /></div>
              <h3 className="mt-5 font-hero text-xl font-bold tracking-tight">{name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-600">{what}</p>
              <p className="mt-3 rounded-xl bg-cream-100 px-3 py-2 text-sm font-semibold text-ink">{example}</p>
              <p className="mt-3 text-sm leading-relaxed text-ink-500">{also}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {extras.map((x) => <span key={x} className="rounded-full border border-line bg-cream-50 px-2.5 py-0.5 text-[11px] font-semibold text-ink-600">{x}</span>)}
              </div>
              <div className="mt-auto pt-6">
                <a href={`#/new?tool=${id}`} data-analytics={`tools_${id}`} className="btn-primary w-fit px-5 py-2.5 text-sm">
                  {cta} <ArrowRight width="16" height="16" />
                </a>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
