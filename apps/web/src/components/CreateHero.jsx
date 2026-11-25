import { useRef, useState } from "react";
import { navigate } from "../router.js";
import { ArrowRight, LinkIcon, UploadIcon } from "./Icons.jsx";

// Top of the workspace: paste a link or upload, plus one-tap tool shortcuts
// that open the uploader already set up for that job.

// A file picked here is handed to the uploader on /new (can't travel in a URL).
export const pendingUpload = { file: null };

const I = (d) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const TOOLS = [
  ["clips", "Best clips", "from-clay to-magenta", I(<><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r=".6" fill="currentColor" /></>)],
  ["parts", "Split into parts", "from-[#2E86FF] to-clay", I(<><rect x="3" y="5" width="5" height="14" rx="1.5" /><rect x="9.5" y="5" width="5" height="14" rx="1.5" /><rect x="16" y="5" width="5" height="14" rx="1.5" /></>)],
  ["split", "Speaker framing", "from-[#14B8A6] to-[#2E86FF]", I(<><rect x="6" y="3" width="12" height="18" rx="2.5" /><path d="M6 12h12" /><circle cx="12" cy="7.5" r="1.6" /><circle cx="12" cy="16.5" r="1.6" /></>)],
  ["captions", "Animated captions", "from-honey to-magenta", I(<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 10.5a2 2 0 1 0 0 3M16 10.5a2 2 0 1 0 0 3" /></>)],
  ["translate", "Translate captions", "from-[#8B5CF6] to-[#EC4899]", I(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>)],
  ["sound", "Sound effects", "from-magenta to-honey", I(<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />)],
  ["brand", "Brand kit", "from-ink to-clay", I(<><path d="M12 3 3 8l9 5 9-5-9-5Z" /><path d="m3 13 9 5 9-5" /></>)],
];

export default function CreateHero() {
  const [url, setUrl] = useState("");
  const fileRef = useRef(null);
  const valid = /^https?:\/\/\S+\.\S+/i.test(url.trim());
  const go = (tool) => {
    if (tool === "brand") return navigate("/brand");
    const q = new URLSearchParams();
    if (tool) q.set("tool", tool);
    if (valid) q.set("url", url.trim());
    navigate(`/new${q.toString() ? `?${q}` : ""}`);
  };

  return (
    <section className="relative isolate mb-8 overflow-hidden rounded-[28px] bg-night px-5 pb-8 pt-10 text-cream-50 sm:px-8 sm:pt-12">
      {/* faint giant wordmark + glows */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 -z-10 -translate-y-1/2 select-none whitespace-nowrap text-center font-hero font-extrabold leading-none tracking-[-0.06em] text-white/[0.045]" style={{ fontSize: "min(19vw, 15rem)" }}>
        ReelForge
      </span>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20 bg-[radial-gradient(55%_70%_at_15%_0%,rgba(108,71,255,0.38),transparent_70%),radial-gradient(40%_60%_at_95%_100%,rgba(255,45,122,0.22),transparent_70%)]" />

      <div className="mx-auto max-w-2xl rounded-[22px] border border-white/12 bg-white/[0.06] p-3 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.7)] backdrop-blur-xl">
        <label className="flex items-center gap-3 rounded-2xl bg-white/[0.07] px-4 py-3.5 ring-1 ring-white/10 transition focus-within:ring-clay/60">
          <LinkIcon width="18" height="18" className="shrink-0 text-cream-100/50" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && valid && go("clips")}
            placeholder="Paste a YouTube or video link" aria-label="Video link"
            className="w-full bg-transparent text-[15px] text-cream-50 placeholder:text-cream-100/45 focus:outline-none" />
        </label>
        <div className="mt-2 flex items-center gap-1 px-1">
          <button type="button" onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold text-cream-100/75 transition hover:bg-white/10 hover:text-cream-50">
            <UploadIcon width="16" height="16" /> Upload a video
          </button>
          <input ref={fileRef} type="file" accept="video/*,audio/*,.mkv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) { pendingUpload.file = f; navigate("/new?from=upload"); } }} />
          <span className="flex-1" />
          <span className="hidden text-xs text-cream-100/40 sm:inline">MP4, MOV, MKV, WEBM or audio</span>
        </div>
        <button type="button" onClick={() => go("clips")}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3.5 font-display text-[15px] font-extrabold text-ink transition hover:bg-cream-50 active:scale-[0.99]">
          {valid ? "Get clips" : "Start a new project"} <ArrowRight width="17" height="17" />
        </button>
      </div>

      <div className="mx-auto mt-8 flex max-w-4xl snap-x gap-3 overflow-x-auto px-1 pb-1 sm:justify-center sm:gap-5">
        {TOOLS.map(([id, label, grad, icon]) => (
          <button key={id} type="button" onClick={() => go(id)}
            className="group flex w-[92px] shrink-0 snap-start flex-col items-center gap-2.5 text-center">
            <span className="relative grid h-16 w-16 place-items-center rounded-full bg-white/[0.07] ring-1 ring-white/10 transition duration-300 group-hover:bg-white/[0.12] group-hover:ring-white/25">
              <span className={`grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br ${grad} text-white shadow-lg`}>{icon}</span>
            </span>
            <span className="text-[13px] font-semibold leading-tight text-cream-100/80 group-hover:text-cream-50">{label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
