import { useEffect, useRef, useState } from "react";
import { requireAccount, useAuth } from "../auth.js";
import { LockIcon, Spinner, UploadIcon, XIcon } from "./Icons.jsx";

export const DEFAULT_WATERMARK = {
  mode: "none", text: "", logoId: null, logoUrl: null,
  position: "smart", motion: "roam", every: 8, opacity: 0.8,
};

// Options for the API (see server.js watermarkOptions).
export function watermarkPayload(w) {
  return {
    watermarkMode: w.mode,
    watermark: w.mode === "text" ? w.text.trim() || null : null,
    watermarkLogo: w.mode === "logo" ? w.logoId : null,
    watermarkPosition: w.position,
    watermarkMotion: w.motion,
    watermarkEvery: w.every,
    watermarkOpacity: w.opacity,
  };
}

const MODES = [["none", "None"], ["reelforge", "ReelForge"], ["text", "Your text"], ["logo", "Your logo"]];
const POSITIONS = [["smart", "Smart"], ["tl", "Top left"], ["tr", "Top right"], ["bl", "Bottom left"], ["br", "Bottom right"]];
const HOP = ["tr", "bl", "tl", "br"];
const SPOT = { tl: "left-[9%] top-[8%]", tr: "right-[9%] top-[8%]", bl: "left-[9%] bottom-[22%]", br: "right-[9%] bottom-[22%]" };

function Seg({ items, value, onChange, size = "md" }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-white p-1">
      {items.map(([k, label, locked]) => (
        <button key={k} type="button" onClick={() => onChange(k)}
          className={`inline-flex items-center gap-1 rounded-full font-bold transition ${size === "sm" ? "px-3 py-1.5 text-xs" : "px-3.5 py-1.5 text-sm"} ${value === k ? "bg-ink text-white shadow" : "text-ink-500 hover:bg-cream-100 hover:text-ink"}`}>
          {locked && <LockIcon width="11" height="11" />}{label}
        </button>
      ))}
    </div>
  );
}

// Phone mock that shows where the mark sits (and hops) over a clip.
function Preview({ w }) {
  const [k, setK] = useState(0);
  const order = w.position === "smart" ? ["tr", "tl"] : [w.position, ...HOP.filter((c) => c !== w.position)];
  useEffect(() => {
    setK(0);
    if (w.motion === "static") return undefined;
    const t = setInterval(() => setK((x) => x + 1), w.motion === "roam" ? 900 : 1300);
    return () => clearInterval(t);
  }, [w.motion, w.position]);
  // roam: show, show, hide, then the next spot
  const step = w.motion === "roam" ? Math.floor(k / 3) : k;
  const hidden = w.motion === "roam" && k % 3 === 2;
  const corner = order[w.motion === "static" ? 0 : step % order.length];
  const mark = w.mode === "reelforge"
    ? <img src="/brand/logo-light.png" alt="" className="h-3.5 w-auto" />
    : w.mode === "logo" && w.logoUrl
      ? <img src={w.logoUrl} alt="" className="h-5 w-auto max-w-[56px] object-contain" />
      : w.mode === "text" ? <span className="text-[9px] font-bold text-white drop-shadow">{w.text || "@yourhandle"}</span> : null;
  return (
    <div className="relative aspect-[9/16] w-[108px] shrink-0 overflow-hidden rounded-[18px] border-[3px] border-ink bg-[radial-gradient(90%_70%_at_50%_30%,#3b2e7a,#0b0720)] shadow-lift">
      <span className="absolute left-1/2 top-[38%] h-9 w-9 -translate-x-1/2 rounded-full bg-white/25" />
      <span className="absolute bottom-[34%] left-1/2 h-12 w-16 -translate-x-1/2 rounded-t-full bg-white/15" />
      <span className="absolute inset-x-3 bottom-[27%] h-1.5 rounded-full bg-white/80" />
      <span className="absolute inset-x-6 bottom-[23%] h-1.5 rounded-full bg-honey/90" />
      {mark && (
        <span key={corner} className={`absolute animate-fade-up transition-opacity duration-300 ${SPOT[corner]}`} style={{ opacity: hidden ? 0 : w.opacity }}>{mark}</span>
      )}
    </div>
  );
}

export default function WatermarkPicker({ value, onChange }) {
  const w = value;
  const set = (patch) => onChange({ ...w, ...patch });
  const { user } = useAuth();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function pickMode(mode) {
    if (mode === "logo" && !user) {
      try { await requireAccount("Create a free account to use your own logo"); } catch { return; }
    }
    set({ mode });
    if (mode === "logo" && !w.logoId) setTimeout(() => fileRef.current?.click(), 50);
  }

  async function upload(file) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/watermark/logo", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Upload failed.");
      set({ mode: "logo", logoId: data.id, logoUrl: data.url });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl2 border border-line bg-white p-4 sm:flex-row">
      <Preview w={w} />
      <div className="min-w-0 flex-1 space-y-3.5">
        <div>
          <p className="label">Watermark</p>
          <Seg items={MODES.map(([k, l]) => [k, l, k === "logo" && !user])} value={w.mode} onChange={pickMode} />
        </div>
        {w.mode === "text" && (
          <input className="input max-w-xs" maxLength={40} value={w.text} onChange={(e) => set({ text: e.target.value })} placeholder="@yourhandle" autoFocus />
        )}
        {w.mode === "logo" && (
          <div className="flex flex-wrap items-center gap-2">
            {w.logoUrl && (
              <span className="inline-flex items-center gap-2 rounded-xl border border-line bg-cream-50 px-2 py-1.5">
                <img src={w.logoUrl} alt="Your logo" className="h-7 w-auto max-w-[80px] object-contain" />
                <button type="button" onClick={() => set({ logoId: null, logoUrl: null, mode: "none" })} className="text-ink-400 hover:text-magenta" aria-label="Remove logo"><XIcon width="14" height="14" /></button>
              </span>
            )}
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className="btn-ghost">
              {busy ? <Spinner width="15" height="15" /> : <UploadIcon width="15" height="15" />} {w.logoUrl ? "Replace logo" : "Upload logo"}
            </button>
            <span className="text-xs text-ink-400">PNG with transparency looks best · max 2 MB</span>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          </div>
        )}
        {error && <p className="text-xs font-medium text-magenta">{error}</p>}
        {w.mode !== "none" && (
          <>
            <div>
              <p className="label">Placement</p>
              <Seg size="sm" items={POSITIONS} value={w.position} onChange={(position) => set({ position })} />
              {w.position === "smart" && <p className="mt-1.5 text-xs text-ink-400">Keeps clear of captions and the app buttons on TikTok, Reels and Shorts, and waits for the hook title.</p>}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <div>
                <p className="label">Motion</p>
                <Seg size="sm" items={[["roam", "Disappears & reappears"], ["hop", "Moves around"], ["static", "Stays put"]]} value={w.motion} onChange={(motion) => set({ motion })} />
              </div>
              {w.motion !== "static" && (
                <label className="text-sm text-ink-600">
                  <span className="label">Every</span>
                  <select value={w.every} onChange={(e) => set({ every: Number(e.target.value) })} className="input w-36 py-2">
                    {[3, 5, 6, 8, 10, 15].map((s) => <option key={s} value={s}>{s} seconds</option>)}
                  </select>
                </label>
              )}
              <label className="min-w-[160px] flex-1">
                <span className="label">Opacity · {Math.round(w.opacity * 100)}%</span>
                <input type="range" min="0.2" max="1" step="0.05" value={w.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })}
                  className="w-full accent-clay" />
              </label>
            </div>
            {w.motion !== "static" && <p className="text-xs text-ink-400">{w.motion === "roam" ? "Fades out, then comes back in another spot. Subtle, and hard to crop out of reposts." : "Moving between corners makes the mark hard to crop out of reposts."}</p>}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- sound effects
// Plays a browser-synthesised preview that matches the engine's sounds.
export function playPreview(mode) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const level = mode === "punchy" ? 0.5 : 0.28;
  const whoosh = (at) => {
    const len = 0.55;
    const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 4; } // pinkish
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.setValueAtTime(600, ctx.currentTime + at);
    bp.frequency.exponentialRampToValueAtTime(3200, ctx.currentTime + at + 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
    g.gain.exponentialRampToValueAtTime(level, ctx.currentTime + at + 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + len);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(ctx.currentTime + at);
  };
  const pop = (at) => {
    const o = ctx.createOscillator(); o.frequency.value = 1150;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level * 0.6, ctx.currentTime + at);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.07);
    o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.08);
  };
  whoosh(0);
  if (mode === "punchy") { pop(0.75); pop(1.15); whoosh(1.5); } else whoosh(1.0);
  setTimeout(() => ctx.close(), 2600);
}

export function SoundPicker({ value, onChange }) {
  const OPTIONS = [
    ["off", "Off", "Just the voice"],
    ["subtle", "Subtle", "Soft whoosh on the hook and scene changes"],
    ["punchy", "Punchy", "Bigger whooshes plus a pop on each caption"],
  ];
  return (
    <div>
      <p className="label">Sound effects</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {OPTIONS.map(([k, label, hint]) => (
          <div key={k} role="radio" aria-checked={value === k} tabIndex={0} onClick={() => onChange(k)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onChange(k)}
            className={`flex cursor-pointer items-start justify-between gap-2 rounded-xl border-2 p-3 transition ${value === k ? "border-clay bg-clay-100/60" : "border-line bg-white hover:border-clay-300"}`}>
            <span>
              <span className="block text-sm font-extrabold text-ink">{label}</span>
              <span className="mt-0.5 block text-xs text-ink-500">{hint}</span>
            </span>
            {k !== "off" && (
              <button type="button" onClick={(e) => { e.stopPropagation(); playPreview(k); onChange(k); }}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-white transition hover:bg-clay active:scale-90" aria-label={`Hear ${label}`} title="Hear it">
                <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.9-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z" fill="currentColor" /></svg>
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-ink-400">Sounds are made by ReelForge, so they're free to use anywhere you post.</p>
    </div>
  );
}
