import { useRef, useState } from "react";
import { ChevronDown, LockIcon, Spinner, UploadIcon } from "./Icons.jsx";

// Brand overlays (Pro): a "now playing" card, up to 3 stickers (GIFs keep
// moving) and an outro card. Templates fill in a sensible start so nobody
// begins from a blank canvas.

export const EMPTY_OVERLAYS = { template: "none", nowPlaying: { on: false }, stickers: [], outro: null };

const TEMPLATES = [
  ["none", "None", "No overlays"],
  ["music", "Music player", "Live bars, title and player buttons"],
  ["podcast", "Podcast", "Live bars with the show name, lower down"],
  ["social", "Social badges", "Your handle or follow badges as stickers"],
  ["clean", "Outro only", "Just an end card with your brand"],
];
const SPOTS = [["tl", "Top left"], ["tc", "Top"], ["tr", "Top right"], ["ml", "Left"], ["c", "Centre"], ["mr", "Right"], ["bl", "Bottom left"], ["bc", "Bottom"], ["br", "Bottom right"]];
const COLORS = ["#FFFFFF", "#FFE14D", "#FFA41B", "#00E5FF", "#FF2D7A", "#8466FF"];
const BGS = ["#000000", "#0B0720", "#FFFFFF", "#6C47FF", "#FF2D7A"];
const cap = (x) => (x ? x[0].toUpperCase() + x.slice(1) : "");
export const assetUrl = (id) => (id ? `/api/brand/assets/${id}` : null);

function Seg({ value, options, onChange }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)} className={`chip px-3 py-1 text-xs ${value === v ? "chip-on" : "chip-off"}`}>{l}</button>
      ))}
    </div>
  );
}

function Swatches({ value, options, onChange }) {
  return (
    <div className="flex gap-1.5">
      {options.map((c) => (
        <button key={c} type="button" onClick={() => onChange(c)} aria-label={c}
          className={`h-6 w-6 rounded-full border border-line transition hover:scale-110 ${value?.toUpperCase() === c ? "ring-2 ring-clay ring-offset-2" : ""}`}
          style={{ background: c }} />
      ))}
    </div>
  );
}

function SpotGrid({ value, onChange }) {
  return (
    <div className="grid w-[66px] grid-cols-3 gap-1 rounded-lg bg-cream-100 p-1" role="radiogroup" aria-label="Position">
      {SPOTS.map(([k, label]) => (
        <button key={k} type="button" title={label} aria-label={label} role="radio" aria-checked={value === k} onClick={() => onChange(k)}
          className={`h-4 w-4 rounded ${value === k ? "bg-clay" : "bg-white hover:bg-clay-100"}`} />
      ))}
    </div>
  );
}

async function uploadAsset(file) {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch("/api/brand/assets", { method: "POST", body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Upload failed.");
  return data.id;
}

function UploadButton({ label, onUploaded, small }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" disabled={busy} onClick={() => ref.current?.click()}
        className={`btn-ghost ${small ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"}`}>
        {busy ? <Spinner width="14" height="14" /> : <UploadIcon width="14" height="14" />} {label}
      </button>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          setError(null);
          try { onUploaded(await uploadAsset(f)); } catch (err) { setError(err.message); } finally { setBusy(false); }
        }} />
      {error && <span className="text-xs text-magenta">{error}</span>}
    </span>
  );
}

// One collapsible part of the overlays (now playing, stickers, outro).
function Part({ title, hint, summary, on, open, onToggle, action, children }) {
  return (
    <div className={`rounded-xl border transition ${open ? "border-clay/30" : "border-line"}`}>
      <div className="flex items-center gap-3 px-3 py-3">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className={`h-2 w-2 shrink-0 rounded-full ${on ? "bg-pine" : "bg-cream-200"}`} aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-bold text-ink">{title}</span>
            <span className="block truncate text-xs text-ink-400">{open ? hint : summary}</span>
          </span>
        </button>
        {action}
        <button type="button" onClick={onToggle} aria-label={open ? `Close ${title}` : `Open ${title}`}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-400 hover:bg-cream-100">
          <ChevronDown width="15" height="15" className={`transition duration-300 ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && <div className="space-y-3 border-t border-line px-3 pb-4 pt-3">{children}</div>}
    </div>
  );
}

export default function OverlaysEditor({ value, onChange, locked, bare = false }) {
  const [part, setPart] = useState(null); // which part is open
  const flip = (k) => setPart((p) => (p === k ? null : k));
  const v = { ...EMPTY_OVERLAYS, ...(value || {}) };
  const np = v.nowPlaying || { on: false };
  const set = (patch) => onChange({ ...v, ...patch });
  const setNp = (patch) => set({ nowPlaying: { position: "center", color: "#FFFFFF", ...np, ...patch } });
  const setSticker = (i, patch) => set({ stickers: v.stickers.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  function applyTemplate(t) {
    if (t === "none") return set({ template: t, nowPlaying: { on: false }, stickers: [], outro: null });
    if (t === "music") return set({ template: t, nowPlaying: { ...np, on: true, position: "center", controls: true, color: np.color || "#FFFFFF" } });
    if (t === "podcast") return set({ template: t, nowPlaying: { ...np, on: true, position: "lower", controls: false, color: np.color || "#FFFFFF" } });
    if (t === "social") return set({ template: t, nowPlaying: { ...np, on: false } });
    return set({ template: t, nowPlaying: { ...np, on: false } });
  }

  return (
    <div className={bare ? "" : "rounded-xl2 border border-line bg-white p-4"}>
      {!bare && (
        <>
          <p className="label mb-0 flex items-center gap-2">Overlays <span className="rounded-full bg-clay-100 px-2 py-0.5 text-[10px] font-bold normal-case tracking-normal text-clay-600">Pro</span></p>
          <p className="mt-1 text-xs text-ink-500">A now-playing card, stickers (GIFs keep moving) and an outro card, added to every clip made with this kit.</p>
        </>
      )}
      {locked && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-clay/25 bg-clay-100/50 px-4 py-3">
          <p className="flex items-center gap-2 text-sm text-ink-600"><LockIcon width="14" height="14" className="text-clay" /> Overlays are part of the Pro plan.</p>
          <a href="#/billing" className="btn-primary px-4 py-2 text-xs">Upgrade to Pro</a>
        </div>
      )}

      <div className={`space-y-4 ${bare ? "" : "mt-4"} ${locked ? "pointer-events-none select-none opacity-50" : ""}`} aria-disabled={locked}>
        <p className="text-xs font-bold uppercase tracking-wider text-ink-400">Start from a template</p>
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {TEMPLATES.map(([k, label, hint]) => (
            <button key={k} type="button" onClick={() => applyTemplate(k)}
              className={`rounded-xl border-2 p-2.5 text-left transition ${v.template === k ? "border-clay bg-clay-100/60" : "border-line hover:border-clay-300"}`}>
              <span className="block text-sm font-extrabold text-ink">{label}</span>
              <span className="mt-0.5 block text-[11px] leading-snug text-ink-500">{hint}</span>
            </button>
          ))}
        </div>

        <p className="pt-1 text-xs font-bold uppercase tracking-wider text-ink-400">Or set each part</p>
        {/* now playing */}
        <Part title="Now-playing card" on={!!np.on} open={part === "np"} onToggle={() => flip("np")}
          hint="Live audio bars, a title, a progress line and optional player buttons"
          summary={np.on ? `${np.title || "Each clip's title"} · ${cap(np.position || "center")}${np.controls ? " · Buttons" : ""}` : "Off"}>
          <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
            <input type="checkbox" checked={!!np.on} onChange={(e) => setNp({ on: e.target.checked })} className="h-4 w-4 accent-[#6C47FF]" />
            Show the now-playing card
          </label>
          {np.on && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="label">Title</p>
                <input className="input py-2" maxLength={60} value={np.title || ""} onChange={(e) => setNp({ title: e.target.value })} placeholder="Empty: each clip's own title" />
              </div>
              <div>
                <p className="label">Second line</p>
                <input className="input py-2" maxLength={60} value={np.subtitle || ""} onChange={(e) => setNp({ subtitle: e.target.value })} placeholder="e.g. your name or show" />
              </div>
              <div>
                <p className="label">Where</p>
                <Seg value={np.position || "center"} options={[["upper", "Upper"], ["center", "Middle"], ["lower", "Lower"]]} onChange={(p) => setNp({ position: p })} />
              </div>
              <div>
                <p className="label">Colour</p>
                <Swatches value={np.color || "#FFFFFF"} options={COLORS} onChange={(c) => setNp({ color: c })} />
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold text-ink-600">
                <input type="checkbox" checked={!!np.controls} onChange={(e) => setNp({ controls: e.target.checked })} className="h-4 w-4 accent-[#6C47FF]" />
                Player buttons (previous, pause, next)
              </label>
            </div>
          )}
        </Part>

        {/* stickers */}
        <Part title="Stickers" on={v.stickers.length > 0} open={part === "st"} onToggle={() => flip("st")}
          hint="Up to 3 images or animated GIFs, e.g. your handle or follow badges"
          summary={v.stickers.length ? `${v.stickers.length} sticker${v.stickers.length === 1 ? "" : "s"}` : "None"}>
          {v.stickers.length < 3 && (
            <UploadButton small label="Add sticker" onUploaded={(id) => set({ stickers: [...v.stickers, { asset: id, position: "br", size: "m", show: "always" }] })} />
          )}
          {v.stickers.map((s, i) => (
            <div key={s.asset} className="flex flex-wrap items-center gap-3 rounded-lg bg-cream-50 p-2">
              <img src={assetUrl(s.asset)} alt="" className="h-12 w-12 rounded-md bg-[#2b2540] object-contain" />
              <SpotGrid value={s.position} onChange={(p) => setSticker(i, { position: p })} />
              <Seg value={s.size} options={[["s", "S"], ["m", "M"], ["l", "L"]]} onChange={(z) => setSticker(i, { size: z })} />
              <Seg value={s.show} options={[["always", "Always"], ["start", "First 5s"], ["end", "Last 5s"]]} onChange={(w) => setSticker(i, { show: w })} />
              <button type="button" onClick={() => set({ stickers: v.stickers.filter((_, j) => j !== i) })} className="ml-auto text-xs font-semibold text-ink-400 hover:text-magenta">Remove</button>
            </div>
          ))}
        </Part>

        {/* outro */}
        <Part title="Outro card" on={!!v.outro} open={part === "ou"} onToggle={() => flip("ou")}
          hint="An end screen after each clip: an image or GIF, 2 to 5 seconds"
          summary={v.outro ? `${v.outro.seconds}s end card` : "None"}>
          <UploadButton small label={v.outro ? "Replace image" : "Upload image or GIF"} onUploaded={(id) => set({ outro: { seconds: 2.5, bg: "#000000", ...(v.outro || {}), asset: id } })} />
          {v.outro && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-cream-50 p-2">
              <img src={assetUrl(v.outro.asset)} alt="" className="h-16 w-9 rounded-md object-contain" style={{ background: v.outro.bg }} />
              <div>
                <p className="label">Length</p>
                <Seg value={String(v.outro.seconds)} options={[["2", "2s"], ["2.5", "2.5s"], ["3", "3s"], ["4", "4s"], ["5", "5s"]]} onChange={(x) => set({ outro: { ...v.outro, seconds: Number(x) } })} />
              </div>
              <div>
                <p className="label">Background</p>
                <Swatches value={v.outro.bg} options={BGS} onChange={(c) => set({ outro: { ...v.outro, bg: c } })} />
              </div>
              <button type="button" onClick={() => set({ outro: null })} className="ml-auto text-xs font-semibold text-ink-400 hover:text-magenta">Remove</button>
            </div>
          )}
        </Part>
      </div>
    </div>
  );
}

// Preview layer for the brand kit phone mock-up.
export function OverlayPreview({ value, tick = 0 }) {
  const v = value || {};
  const np = v.nowPlaying || {};
  const top = { upper: "28%", center: "46%", lower: "62%" }[np.position || "center"];
  const spot = {
    tl: "left-2 top-[7%]", tc: "left-1/2 top-[7%] -translate-x-1/2", tr: "right-2 top-[7%]",
    ml: "left-2 top-1/2 -translate-y-1/2", c: "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2", mr: "right-2 top-1/2 -translate-y-1/2",
    bl: "left-2 bottom-[10%]", bc: "left-1/2 bottom-[10%] -translate-x-1/2", br: "right-2 bottom-[10%]",
  };
  const width = { s: "18%", m: "28%", l: "40%" };
  return (
    <>
      {np.on && (
        <div className="pointer-events-none absolute inset-x-[12%] text-center" style={{ top, color: np.color || "#FFFFFF" }}>
          <div className="flex h-7 items-end justify-center gap-[3px]">
            {Array.from({ length: 22 }, (_, i) => (
              <span key={i} className="w-[3px] rounded-sm" style={{ background: "currentColor", height: `${15 + Math.abs(Math.sin((i + tick) * 1.7)) * 85}%` }} />
            ))}
          </div>
          <p className="mt-1 truncate text-[10px] font-extrabold tracking-wider">{(np.title || "Your clip title").toUpperCase()}</p>
          <div className="relative mx-auto mt-1 h-[2px] w-1/2">
            <div className="absolute inset-0 opacity-30" style={{ background: "currentColor" }} />
            <div className="relative h-full" style={{ background: "currentColor", width: `${(tick % 20) * 5}%` }} />
          </div>
          {np.subtitle && <p className="mt-0.5 truncate text-[8px] opacity-75">{np.subtitle}</p>}
          {np.controls && (
            <div className="mt-2 flex items-center justify-center gap-2">
              {["⏮", "⏸", "⏭"].map((g, i) => (
                <span key={g} className={`grid place-items-center rounded-full border border-current/60 bg-white/10 text-[8px] ${i === 1 ? "h-6 w-6" : "h-5 w-5"}`}>{g}</span>
              ))}
            </div>
          )}
        </div>
      )}
      {(v.stickers || []).map((s) => (
        <img key={s.asset} src={assetUrl(s.asset)} alt="" className={`pointer-events-none absolute ${spot[s.position] || spot.br}`} style={{ width: width[s.size] || width.m }} />
      ))}
    </>
  );
}
