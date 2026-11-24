import { useEffect } from "react";
import { ArrowRight, FilmIcon, UploadIcon, ShareIcon, UserIcon } from "../components/Icons.jsx";
import { useAuth } from "../auth.js";
import { navigate } from "../router.js";

// A timeline that "plays" into a missing clip: the page that didn't make the cut.
const TRACKS = [
  { label: "V1", color: "from-clay to-clay-500", blocks: [[0, 18], [19, 15], [52, 22], [75, 25]] },
  { label: "T1", color: "from-magenta to-[#FF5C97]", blocks: [[2, 12], [21, 10], [54, 14], [78, 19]] },
  { label: "A1", color: "from-honey to-[#FFC15C]", wave: true, blocks: [[0, 34], [52, 48]] },
];
const GAP = [34, 18]; // where the playhead stops

function Wave() {
  return (
    <svg className="absolute inset-0 h-full w-full opacity-60" preserveAspectRatio="none" viewBox="0 0 100 20" aria-hidden="true">
      <path d={Array.from({ length: 50 }, (_, i) => {
        const h = 3 + Math.abs(Math.sin(i * 1.7) * 6 + Math.sin(i * 0.6) * 3);
        return `M${i * 2 + 1} ${10 - h / 2}v${h}`;
      }).join("")} stroke="#0B0720" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

function Timeline({ path }) {
  return (
    <div className="nf-timeline relative mx-auto mt-12 w-full max-w-4xl rounded-2xl border border-white/10 bg-night-800/80 p-4 shadow-[0_40px_80px_-40px_rgba(108,71,255,0.6)] sm:p-5" aria-hidden="true">
      {/* Ruler */}
      <div className="mb-3 flex items-center justify-between gap-3 font-mono text-[10px] text-cream-100/40">
        <span className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-magenta nf-rec" /> REC
          <span className="ml-2 hidden truncate text-cream-100/60 sm:inline">{path}</span>
        </span>
        <span className="tabular-nums text-cream-100/70">00:04:04:00</span>
      </div>
      <div className="relative pl-9">
        <div className="mb-2 flex justify-between font-mono text-[9px] text-cream-100/30">
          {["00:00", "00:30", "01:00", "01:30", "02:00", "02:30", "03:00"].map((t) => <span key={t}>{t}</span>)}
        </div>
        <div className="space-y-2">
          {TRACKS.map((t) => (
            <div key={t.label} className="relative h-8 rounded-md bg-white/[0.04] sm:h-9">
              <span className="absolute -left-9 top-1/2 w-7 -translate-y-1/2 text-center font-mono text-[10px] font-bold text-cream-100/40">{t.label}</span>
              {t.blocks.map(([x, w]) => (
                <span key={x} className={`absolute inset-y-0.5 overflow-hidden rounded-[5px] bg-gradient-to-r ${t.color}`} style={{ left: `${x}%`, width: `${w}%` }}>
                  {t.wave && <Wave />}
                </span>
              ))}
            </div>
          ))}
          {/* The missing clip spans all tracks */}
          <div className="nf-gap pointer-events-none absolute bottom-0 top-[18px] grid place-items-center rounded-md border-2 border-dashed border-magenta/70"
            style={{ left: `calc(2.25rem + (100% - 2.25rem) * ${GAP[0] / 100})`, width: `calc((100% - 2.25rem) * ${GAP[1] / 100})` }}>
            <span className="translate-x-[12%] rounded-full bg-magenta px-1.5 py-0.5 font-mono text-[8px] font-extrabold tracking-wider text-white shadow-lg sm:px-2.5 sm:py-1 sm:text-[10px]">404</span>
          </div>
        </div>
        {/* Playhead */}
        <div className="nf-playhead pointer-events-none absolute bottom-[-6px] top-[14px] w-0" style={{ "--stop": `${GAP[0] + GAP[1] * 0.2}%` }}>
          <span className="absolute -top-1 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 rounded-[2px] bg-white" />
          <span className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-white shadow-[0_0_12px_2px_rgba(255,255,255,0.5)]" />
        </div>
      </div>
    </div>
  );
}

export default function NotFoundView({ path = "" }) {
  const { user } = useAuth();
  const shown = (path || window.location.hash.replace(/^#/, "") || "/").slice(0, 60);

  useEffect(() => {
    const prev = document.title;
    document.title = "Page not found · ReelForge";
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "h") navigate("/");
      if (e.key.toLowerCase() === "p") navigate("/projects");
    };
    window.addEventListener("keydown", onKey);
    return () => { document.title = prev; window.removeEventListener("keydown", onKey); };
  }, []);

  const links = [
    { to: "/", Icon: UploadIcon, title: "Start a new project", body: "Drop a video or paste a link. Clips in minutes.", key: "H" },
    { to: "/projects", Icon: FilmIcon, title: "My projects", body: "Everything you've clipped, ready to preview.", key: "P" },
    user
      ? { to: "/accounts", Icon: ShareIcon, title: "Connected channels", body: "YouTube, TikTok, Instagram and Facebook." }
      : { to: "/signup", Icon: UserIcon, title: "Create a free account", body: "Download, publish and keep your clips." },
  ];

  return (
    <div className="px-3 pb-16 pt-4 sm:px-5 sm:pt-6">
      <section className="relative isolate overflow-hidden rounded-[28px] bg-night px-5 pb-12 pt-14 text-center text-cream-50 sm:px-10 sm:pb-16 sm:pt-20">
        {/* Glows (radial gradients, no blur filters) */}
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_20%_0%,rgba(108,71,255,0.45),transparent_70%),radial-gradient(45%_40%_at_90%_10%,rgba(255,45,122,0.3),transparent_70%),radial-gradient(50%_50%_at_50%_110%,rgba(255,164,27,0.18),transparent_70%)]" />
        <div className="pointer-events-none absolute inset-0 -z-10 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(70%_60%_at_50%_30%,#000,transparent)]" />

        <p className="inline-flex animate-fade-up items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-cream-100/70">
          <span className="h-1.5 w-1.5 rounded-full bg-magenta" /> Error 404
        </p>

        <h1 className="mx-auto mt-6 flex animate-fade-up items-center justify-center gap-1 font-hero text-[clamp(6rem,22vw,15rem)] font-extrabold leading-[0.85] tracking-tighter" aria-label="404">
          <span className="nf-digit bg-gradient-to-b from-white to-white/55 bg-clip-text text-transparent">4</span>
          {/* The 0 is a play button that won't play */}
          <span className="relative grid aspect-square w-[0.78em] place-items-center">
            <span className="nf-ring absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,#6C47FF,#FF2D7A,#FFA41B,#6C47FF)] p-[0.075em]">
              <span className="block h-full w-full rounded-full bg-night" />
            </span>
            <svg viewBox="0 0 24 24" className="relative w-[0.3em] translate-x-[0.03em] text-white" aria-hidden="true">
              <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.4-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" fill="currentColor" />
            </svg>
          </span>
          <span className="nf-digit bg-gradient-to-b from-white to-white/55 bg-clip-text text-transparent [animation-delay:120ms]">4</span>
        </h1>

        <h2 className="mt-6 animate-fade-up font-display text-3xl font-extrabold tracking-tight sm:text-5xl [animation-delay:80ms]">
          This scene didn't make the cut.
        </h2>
        <p className="mx-auto mt-4 max-w-xl animate-fade-up text-base text-cream-100/65 sm:text-lg [animation-delay:140ms]">
          The page you're after was trimmed, moved, or never rendered. Let's get you back to the good part.
        </p>

        <div className="mt-8 flex animate-fade-up flex-wrap items-center justify-center gap-3 [animation-delay:200ms]">
          <a href="#/" className="btn-accent px-6 py-3.5 text-sm">Back to ReelForge <ArrowRight width="16" height="16" /></a>
          <button type="button" onClick={() => (window.history.length > 1 ? window.history.back() : navigate("/"))}
            className="rounded-full border border-white/20 px-6 py-3.5 text-sm font-bold text-cream-50 transition hover:bg-white/10">
            Go back
          </button>
        </div>

        <Timeline path={shown} />
      </section>

      <div className="wrap mt-8 grid gap-4 sm:grid-cols-3">
        {links.map(({ to, Icon, title, body, key }) => (
          <a key={to} href={`#${to}`} className="card group flex items-start gap-4 p-5 transition hover:-translate-y-1 hover:shadow-lift">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-clay-100 text-clay transition group-hover:bg-clay group-hover:text-white">
              <Icon width="20" height="20" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2 font-display font-bold text-ink">
                {title}
                {key && <kbd className="hidden rounded-md border border-line bg-cream-50 px-1.5 font-mono text-[10px] font-bold text-ink-400 sm:inline">{key}</kbd>}
              </span>
              <span className="mt-1 block text-sm text-ink-500">{body}</span>
            </span>
            <ArrowRight width="16" height="16" className="mt-1 shrink-0 text-ink-400 transition group-hover:translate-x-1 group-hover:text-clay" />
          </a>
        ))}
      </div>
    </div>
  );
}
