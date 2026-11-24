import { PlayIcon, SparkIcon, CaptionsIcon } from "./Icons.jsx";

// A stylised preview of the product — faux 9:16 clip tiles in an app frame.
const TILES = [
  { tint: "from-clay-500 to-honey", score: 92, cap: "THE SECRET NOBODY TELLS YOU" },
  { tint: "from-pine-500 to-pine", score: 88, cap: "THIS CHANGED EVERYTHING" },
  { tint: "from-honey to-clay-500", score: 85, cap: "WATCH THIS FIRST" },
  { tint: "from-pine to-ink-700", score: 81, cap: "HOW IT ACTUALLY WORKS" },
];

function Tile({ tint, score, cap, i }) {
  return (
    <div
      className="relative aspect-[9/16] overflow-hidden rounded-xl2 border border-line bg-paper shadow-soft"
      style={{ animation: `float 6s ease-in-out ${i * 0.5}s infinite` }}
    >
      <div className={`absolute inset-0 bg-gradient-to-br ${tint} opacity-90`} />
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,rgba(255,255,255,0.22),transparent_55%)]" />
      <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-black/35 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
        <SparkIcon width="11" height="11" /> {score}
      </span>
      <span className="absolute inset-0 grid place-items-center">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-white/90 text-ink shadow">
          <PlayIcon width="16" height="16" />
        </span>
      </span>
      <span className="absolute inset-x-2 bottom-3 text-center text-[11px] font-bold leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">
        {cap}
      </span>
    </div>
  );
}

export default function ProductPreview() {
  return (
    <div className="relative mx-auto max-w-4xl">
      <div className="rounded-xl3 border border-line bg-paper/80 p-3 shadow-lift backdrop-blur-sm">
        <div className="mb-3 flex items-center gap-2 px-2 pt-1">
          <span className="h-2.5 w-2.5 rounded-full bg-clay-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-honey" />
          <span className="h-2.5 w-2.5 rounded-full bg-pine-100" />
          <span className="ml-3 inline-flex items-center gap-1.5 rounded-md bg-cream-100 px-2.5 py-1 text-[11px] font-medium text-ink-500">
            <CaptionsIcon width="12" height="12" /> 12 clips ready · ranked by score
          </span>
        </div>
        <div className="grid grid-cols-4 gap-3 rounded-xl2 bg-cream-50 p-3">
          {TILES.map((t, i) => <Tile key={i} {...t} i={i} />)}
        </div>
      </div>
    </div>
  );
}
