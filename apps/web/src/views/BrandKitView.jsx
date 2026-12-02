import { useEffect, useMemo, useState } from "react";
import ConfirmAction from "../components/ConfirmAction.jsx";
import { api } from "../api.js";
import { useTick } from "../components/landing/HeroDemo.jsx";
import { CheckIcon, PlusIcon, Spinner, TrashIcon, EyeIcon, ChevronDown, LockIcon } from "../components/Icons.jsx";
import WatermarkPicker, { DEFAULT_WATERMARK, watermarkPayload } from "../components/WatermarkPicker.jsx";
import OverlaysEditor, { EMPTY_OVERLAYS, OverlayPreview } from "../components/OverlaysEditor.jsx";
import { useAuth } from "../auth.js";

const isNone = (v) => String(v || "").toLowerCase() === "none";
// Watermark settings stored on a kit -> picker state.
const wmFromKit = (c = {}) => ({
  ...DEFAULT_WATERMARK,
  mode: c.watermarkMode || (c.watermark ? "text" : "none"),
  text: c.watermark || "",
  logoId: c.watermarkLogo || null,
  logoUrl: c.watermarkLogo ? `/api/watermark/logo/${c.watermarkLogo}` : null,
  position: c.watermarkPosition || "smart",
  motion: c.watermarkMotion || "static",
  every: c.watermarkEvery || 6,
  opacity: c.watermarkOpacity || 0.8,
});
const WM_SPOT = { smart: "right-3 top-[12%]", tr: "right-3 top-[12%]", tl: "left-3 top-[12%]", br: "right-3 bottom-[18%]", bl: "left-3 bottom-[18%]" };

const PRESETS = [
  ["bold_center", "Bold pop"], ["karaoke", "Karaoke"], ["clean_lower", "Clean lower"], ["boxed", "Boxed"], ["bold_yellow", "Bold yellow"], ["neon", "Neon"], ["minimal", "Minimal"], ["impact", "Impact"],
];
const PRESET_DEFAULTS = {
  bold_center: { position: "middle", animation: "pop", uppercase: true, boxed: false, size: "l" },
  karaoke: { position: "bottom", animation: "karaoke", uppercase: true, boxed: false, size: "l" },
  clean_lower: { position: "bottom", animation: "fade", uppercase: false, boxed: false, size: "m" },
  bold_yellow: { position: "middle", animation: "pop", uppercase: true, boxed: false, size: "l", textColor: "#FFE100" },
  neon: { position: "bottom", animation: "karaoke", uppercase: true, boxed: false, size: "l", textColor: "#00E5FF", outlineColor: "#0B2A60", highlightColor: "#FF2D7A" },
  minimal: { position: "top", animation: "fade", uppercase: false, boxed: false, size: "s" },
  impact: { position: "middle", animation: "pop", uppercase: true, boxed: false, size: "xl", font: "Impact" },
  boxed: { position: "bottom", animation: "fade", uppercase: false, boxed: true, size: "m" },
};
const EMPTY = {
  preset: "bold_center", font: "Arial Black", size: "l", position: "middle", animation: "pop", uppercase: true,
  boxed: false, textColor: "#FFFFFF", outlineColor: "#000000", highlightColor: "#FFA41B", boxColor: "#000000",
  progressBar: true, progressColor: "#FF2D7A", hookTitle: true, watermark: "",
};
const SIZE_PX = { s: 15, m: 18, l: 22, xl: 27 };
const SWATCHES = ["#FFFFFF", "#FFA41B", "#FFE14D", "#00E5FF", "#7CFF6B", "#FF2D7A", "#8466FF", "#000000"];

// ------------------------------------------------------------------ preview
function CaptionPreview({ c, wm, overlays }) {
  const t = useTick(420);
  const words = ["THIS", "CHANGED", "EVERYTHING", "FOR", "ME"];
  const shown = c.uppercase ? words : words.map((w) => w[0] + w.slice(1).toLowerCase());
  const active = t % shown.length;
  const pos = c.position === "top" ? "top-[18%]" : c.position === "middle" ? "top-1/2 -translate-y-1/2" : "bottom-[16%]";
  const textNone = isNone(c.textColor) && !isNone(c.outlineColor);
  const stroke = isNone(c.outlineColor) ? null : c.outlineColor;
  const outline = stroke
    ? `-2px -2px 0 ${stroke}, 2px -2px 0 ${stroke}, -2px 2px 0 ${stroke}, 2px 2px 0 ${stroke}, 0 3px 6px rgba(0,0,0,.45)`
    : "none";
  const style = {
    fontFamily: `"${c.font}", Arial, sans-serif`,
    fontSize: SIZE_PX[c.size] || 22,
    fontWeight: 800,
    color: textNone ? "transparent" : isNone(c.textColor) ? "#FFFFFF" : c.textColor,
    WebkitTextStroke: textNone ? `2px ${stroke}` : undefined,
    textShadow: c.boxed || textNone ? "none" : outline,
    background: c.boxed && !isNone(c.boxColor) ? `${c.boxColor}cc` : "transparent",
    padding: c.boxed ? "4px 10px" : 0,
    borderRadius: c.boxed ? 8 : 0,
    lineHeight: 1.15,
  };
  const animKey = c.animation === "karaoke" ? "k" : `${Math.floor(t / 4)}`;
  const progress = ((t % 24) / 24) * 100;

  return (
    <div className="relative mx-auto aspect-[9/16] w-full max-w-[300px] overflow-hidden rounded-[2.2rem] border-[6px] border-night-700 bg-gradient-to-b from-[#2B1A6E] to-[#0B0720] shadow-lift">
      <div className="absolute inset-x-[14%] bottom-0">
        <svg viewBox="0 0 100 120" className="w-full" aria-hidden="true">
          <circle cx="50" cy="38" r="21" fill="#C9C2FF" opacity=".85" />
          <path d="M12 120c0-27 17-45 38-45s38 18 38 45Z" fill="#C9C2FF" opacity=".6" />
        </svg>
      </div>
      {c.hookTitle && (
        <div className="absolute inset-x-4 top-[8%] text-center">
          <span className="inline-block rounded-lg bg-[#141414] px-3 py-1.5 text-[13px] font-bold text-white" style={{ fontFamily: `"${c.font}", Arial` }}>
            Why most creators quit
          </span>
        </div>
      )}
      {wm && wm.mode !== "none" && (
        <span className={`absolute ${WM_SPOT[wm.position] || WM_SPOT.smart}`} style={{ opacity: wm.opacity }}>
          {wm.mode === "reelforge" && <img src="/brand/logo-light.png" alt="" className="h-4 w-auto" />}
          {wm.mode === "logo" && wm.logoUrl && <img src={wm.logoUrl} alt="" className="h-6 w-auto max-w-[70px] object-contain" />}
          {wm.mode === "text" && <span className="text-[10px] font-bold text-white">{wm.text || "@yourhandle"}</span>}
        </span>
      )}
      <div className={`absolute inset-x-3 text-center ${pos}`}>
        <span key={animKey} className={`inline-block ${c.animation === "pop" ? "animate-pop-in" : c.animation === "fade" ? "animate-fade-up" : ""}`} style={style}>
          {(c.animation === "karaoke" ? shown.slice(0, 3) : shown.slice(0, 3)).map((w, i) => (
            <span key={i} style={c.animation === "karaoke" && i === active % 3 ? { color: isNone(c.highlightColor) ? undefined : c.highlightColor, display: "inline-block", transform: "scale(1.12)" } : undefined}>
              {w}{i < 2 ? " " : ""}
            </span>
          ))}
        </span>
      </div>
      <OverlayPreview value={overlays} tick={t} />
      {c.progressBar && !isNone(c.progressColor) && (
        <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/15">
          <div className="h-full transition-all duration-300" style={{ width: `${progress}%`, background: c.progressColor }} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ controls
function Group({ label, children }) {
  return (
    <div>
      <p className="label">{label}</p>
      {children}
    </div>
  );
}

function Seg({ value, options, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)} className={`chip ${value === v ? "chip-on" : "chip-off"}`}>{l}</button>
      ))}
    </div>
  );
}

function ColorPick({ value, onChange }) {
  const none = isNone(value);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => onChange("none")} aria-label="None (transparent)" title="None (transparent)"
        className={`relative h-7 w-7 overflow-hidden rounded-full border transition hover:scale-110 ${none ? "ring-2 ring-clay ring-offset-2" : "border-line"}`}
        style={{ backgroundImage: "conic-gradient(#e2deef 25%, #fff 0 50%, #e2deef 0 75%, #fff 0)", backgroundSize: "10px 10px" }}>
        <span className="absolute left-1/2 top-1/2 h-[2px] w-[130%] -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-magenta" />
      </button>
      {SWATCHES.map((s) => (
        <button key={s} type="button" onClick={() => onChange(s)} aria-label={s}
          className={`h-7 w-7 rounded-full border transition hover:scale-110 ${value?.toUpperCase() === s ? "ring-2 ring-clay ring-offset-2" : "border-line"}`}
          style={{ background: s }} />
      ))}
      <label className="relative h-7 w-7 cursor-pointer overflow-hidden rounded-full border border-line" title="Custom colour"
        style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}>
        <input type="color" value={none || !value ? "#FFFFFF" : value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      <code className="text-xs text-ink-400">{none ? "None" : value}</code>
    </div>
  );
}

// A section of the kit editor that opens and closes; closed, it shows a
// one-line summary of its settings so nothing is hidden by surprise.
export function Section({ title, badge, hint, summary, open, onToggle, children }) {
  return (
    <div className={`rounded-2xl border bg-white transition ${open ? "border-clay/30 shadow-soft" : "border-line hover:border-clay/30"}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-4 text-left sm:px-5">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">{title}{badge}</span>
          <span className="mt-1 flex min-h-[18px] items-center gap-1.5 truncate text-xs text-ink-400">{open ? hint : summary}</span>
        </span>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition ${open ? "bg-clay-100 text-clay-600" : "bg-cream-100 text-ink-400"}`}>
          <ChevronDown width="16" height="16" className={`transition duration-300 ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="overflow-hidden">
          <div className="space-y-6 border-t border-line px-4 pb-6 pt-5 sm:px-5">{children}</div>
        </div>
      </div>
    </div>
  );
}

const Dot = ({ c }) => (
  <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-line"
    style={isNone(c) ? { backgroundImage: "linear-gradient(135deg, #fff 45%, #FF2D7A 45% 55%, #fff 55%)" } : { background: c }} />
);
const WM_LABEL = { none: "No watermark", reelforge: "RinDrow logo", logo: "Your logo", text: "Text" };
const SIZE_LABEL = { s: "Small", m: "Medium", l: "Large", xl: "Extra large" };
const cap = (x) => (x ? x[0].toUpperCase() + x.slice(1) : "");

function Toggle({ on, onChange, label }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="flex items-center gap-2.5 text-sm font-semibold text-ink-600">
      <span className={`relative h-5 w-9 rounded-full transition ${on ? "bg-clay" : "bg-cream-200"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
      {label}
    </button>
  );
}

// ------------------------------------------------------------------ page
export default function BrandKitView() {
  const [kits, setKits] = useState(null);
  const [fonts, setFonts] = useState(["Arial", "Arial Black", "Impact"]);
  const [activeId, setActiveId] = useState(null); // null = new kit
  const [name, setName] = useState("My brand");
  const [cfg, setCfg] = useState(EMPTY);
  const [wm, setWm] = useState(DEFAULT_WATERMARK);
  const [overlays, setOverlays] = useState(EMPTY_OVERLAYS);
  const [openSec, setOpenSec] = useState(() => {
    try { return JSON.parse(localStorage.getItem("rf_bk_sections")) || { look: true }; } catch { return { look: true }; }
  });
  const toggleSec = (k) => setOpenSec((o) => {
    const n = { ...o, [k]: !o[k] };
    localStorage.setItem("rf_bk_sections", JSON.stringify(n));
    return n;
  });
  const { user, isAdmin } = useAuth();
  const overlaysLocked = !(user?.plan === "pro" || isAdmin);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = async (selectId) => {
    const data = await api.brandKits();
    setKits(data.kits);
    setFonts(data.fonts);
    const pick = data.kits.find((k) => k.id === selectId) || data.kits[0];
    if (pick) select(pick);
  };
  useEffect(() => { load().catch((e) => setMsg({ ok: false, text: e.message })); }, []);

  function select(k) {
    setActiveId(k.id);
    setName(k.name);
    setCfg({ ...EMPTY, ...k.config, watermark: k.config.watermark || "" });
    setWm(wmFromKit(k.config));
    setOverlays({ ...EMPTY_OVERLAYS, ...(k.config.overlays || {}) });
    setMsg(null);
  }

  function startNew() {
    setActiveId(null);
    setName(`Brand ${((kits || []).length || 0) + 1}`);
    setCfg(EMPTY);
    setWm(DEFAULT_WATERMARK);
    setOverlays(EMPTY_OVERLAYS);
    setMsg(null);
  }

  const set = (k) => (v) => setCfg((c) => ({ ...c, [k]: v }));
  const applyPreset = (preset) => setCfg((c) => ({ ...c, preset, ...PRESET_DEFAULTS[preset] }));
  const active = useMemo(() => (kits || []).find((k) => k.id === activeId), [kits, activeId]);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const payload = { ...cfg, ...watermarkPayload(wm), ...(overlaysLocked ? {} : { overlays }) };
      const { kit } = activeId ? await api.updateKit(activeId, { name, config: payload }) : await api.createKit(name, payload);
      await load(kit.id);
      setMsg({ ok: true, text: "Saved. Pick this kit when you generate or restyle clips." });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  async function makeDefault() {
    await api.updateKit(activeId, { isDefault: true });
    await load(activeId);
  }

  async function remove() {
    await api.deleteKit(activeId);
    setActiveId(null);
    await load();
    if (!(kits || []).length) startNew();
  }

  if (!kits) return <div className="grid place-items-center py-40 text-clay"><Spinner width="30" height="30" /></div>;

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Brand kit</h1>
          <p className="mt-1 text-ink-500">Design your caption look once. Every clip you generate or restyle can use it.</p>
        </div>
        <button onClick={startNew} className="btn-ghost"><PlusIcon width="16" height="16" /> New kit</button>
      </div>

      <div className="grid gap-6 xl:grid-cols-[240px_minmax(0,1fr)_340px] lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* kit list */}
        <aside className="space-y-2 lg:col-span-2 xl:col-span-1">
          <div className="flex gap-2 overflow-x-auto pb-1 xl:flex-col xl:overflow-visible">
            {kits.map((k) => (
              <button key={k.id} onClick={() => select(k)}
                className={`flex shrink-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition xl:w-full ${k.id === activeId ? "border-clay bg-clay-100/60" : "border-line bg-paper hover:border-clay/40"}`}>
                <span className="h-8 w-8 shrink-0 rounded-lg" style={{ background: `linear-gradient(135deg, ${k.config.highlightColor || "#FFA41B"}, ${k.config.progressColor || "#FF2D7A"})` }} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{k.name}</span>
                  <span className="block text-[11px] text-ink-400">{k.isDefault ? "Default" : (k.config.font || "Arial")}</span>
                </span>
              </button>
            ))}
            {!activeId && (
              <div className="flex shrink-0 items-center gap-3 rounded-xl border border-dashed border-clay bg-clay-100/40 px-3 py-2.5 xl:w-full">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-clay text-white"><PlusIcon width="14" height="14" /></span>
                <span className="text-sm font-semibold text-clay-600">New kit (unsaved)</span>
              </div>
            )}
          </div>
        </aside>

        {/* editor */}
        <section className="min-w-0">
          <div className="card mb-4 p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <label className="label">Kit name</label>
                <input className="input py-3" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              </div>
              {active && !active.isDefault && <button onClick={makeDefault} className="btn-ghost">Make default</button>}
              {active?.isDefault && <span className="badge h-fit border-pine/25 bg-pine-100 py-1.5 text-pine"><CheckIcon width="11" height="11" /> Default kit</span>}
            </div>
            <div className="mt-5">
              <p className="label">Starting style <span className="normal-case tracking-normal text-ink-400">pick one, then fine-tune below</span></p>
              <Seg value={cfg.preset} options={PRESETS} onChange={applyPreset} />
            </div>
          </div>

          <div className="space-y-3">
            <Section title="Caption look" open={!!openSec.look} onToggle={() => toggleSec("look")}
              hint="Font, size, where captions sit and how they move"
              summary={`${cfg.font} · ${SIZE_LABEL[cfg.size] || cfg.size} · ${cap(cfg.position)} · ${cap(cfg.animation)}${cfg.uppercase ? " · Uppercase" : ""}${cfg.boxed ? " · Boxed" : ""}`}>
              <div className="grid gap-6 md:grid-cols-2">
                <Group label="Font">
                  <select className="input py-2.5" value={cfg.font} onChange={(e) => set("font")(e.target.value)} style={{ fontFamily: `"${cfg.font}"` }}>
                    {fonts.map((f) => <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>{f}</option>)}
                  </select>
                </Group>
                <Group label="Size"><Seg value={cfg.size} options={[["s", "S"], ["m", "M"], ["l", "L"], ["xl", "XL"]]} onChange={set("size")} /></Group>
                <Group label="Position"><Seg value={cfg.position} options={[["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]]} onChange={set("position")} /></Group>
                <Group label="Animation"><Seg value={cfg.animation} options={[["pop", "Pop"], ["bounce", "Bounce"], ["flip", "Flip"], ["karaoke", "Karaoke"], ["typewriter", "Typewriter"], ["fade", "Fade"], ["none", "None"]]} onChange={set("animation")} /></Group>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <Toggle on={cfg.uppercase} onChange={set("uppercase")} label="UPPERCASE" />
                <Toggle on={cfg.boxed} onChange={set("boxed")} label="Boxed captions" />
              </div>
            </Section>

            <Section title="Colours" open={!!openSec.colours} onToggle={() => toggleSec("colours")}
              hint="Text, outline or box, karaoke highlight and progress bar"
              summary={<><Dot c={cfg.textColor} /> Text <Dot c={cfg.boxed ? cfg.boxColor : cfg.outlineColor} /> {cfg.boxed ? "Box" : "Outline"} <Dot c={cfg.highlightColor} /> Highlight <Dot c={cfg.progressColor} /> Bar</>}>
              <div className="grid gap-6 md:grid-cols-2">
                <Group label="Text colour"><ColorPick value={cfg.textColor} onChange={set("textColor")} /></Group>
                <Group label={cfg.boxed ? "Box colour" : "Outline colour"}>
                  <ColorPick value={cfg.boxed ? cfg.boxColor : cfg.outlineColor} onChange={set(cfg.boxed ? "boxColor" : "outlineColor")} />
                </Group>
                <Group label="Highlight colour (karaoke word)"><ColorPick value={cfg.highlightColor} onChange={set("highlightColor")} /></Group>
                <Group label="Progress bar colour"><ColorPick value={cfg.progressColor} onChange={set("progressColor")} /></Group>
              </div>
              {isNone(cfg.textColor) && isNone(cfg.outlineColor) && (
                <p className="rounded-xl border border-honey/40 bg-honey/10 px-4 py-2.5 text-sm text-ink-600">
                  Text and outline can't both be None, or the captions would be invisible. We'll use white text.
                </p>
              )}
            </Section>

            <Section title="Extras" open={!!openSec.extras} onToggle={() => toggleSec("extras")}
              hint="A title card at the start and a progress bar along the bottom"
              summary={`Hook title ${cfg.hookTitle ? "on" : "off"} · Progress bar ${cfg.progressBar ? "on" : "off"}`}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-line p-4">
                  <Toggle on={cfg.hookTitle} onChange={set("hookTitle")} label="Hook title card" />
                  <p className="mt-2 text-xs text-ink-400">A bold title over the first seconds that tells viewers why to keep watching.</p>
                </div>
                <div className="rounded-xl border border-line p-4">
                  <Toggle on={cfg.progressBar} onChange={set("progressBar")} label="Progress bar" />
                  <p className="mt-2 text-xs text-ink-400">A thin bar along the bottom that fills as the clip plays.</p>
                </div>
              </div>
            </Section>

            <Section title="Watermark" open={!!openSec.watermark} onToggle={() => toggleSec("watermark")}
              hint="Our logo, your logo, your handle as text, or none"
              summary={`${WM_LABEL[wm.mode] || "No watermark"}${wm.mode !== "none" ? ` · ${wm.position === "smart" ? "Smart position" : wm.position.toUpperCase()}${wm.motion !== "static" ? ` · ${cap(wm.motion)}` : ""}` : ""}`}>
              <WatermarkPicker value={wm} onChange={setWm} />
            </Section>

            <Section title="Overlays" open={!!openSec.overlays} onToggle={() => toggleSec("overlays")}
              badge={<span className="rounded-full bg-clay-100 px-2 py-0.5 text-[10px] font-bold text-clay-600">Pro</span>}
              hint="Now-playing card, stickers and an outro card on every clip"
              summary={overlaysLocked
                ? <><LockIcon width="12" height="12" /> Available on Pro</>
                : [overlays.nowPlaying?.on && "Now-playing card", overlays.stickers?.length && `${overlays.stickers.length} sticker${overlays.stickers.length === 1 ? "" : "s"}`, overlays.outro && "Outro card"].filter(Boolean).join(" · ") || "None yet"}>
              <OverlaysEditor value={overlays} onChange={setOverlays} locked={overlaysLocked} bare />
            </Section>
          </div>

          <div className="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-paper/95 p-3 shadow-lift backdrop-blur">
            <button onClick={save} disabled={busy} className="btn-primary px-6 py-3 text-sm">
              {busy ? <Spinner width="16" height="16" /> : <CheckIcon width="16" height="16" />} {activeId ? "Save changes" : "Create kit"}
            </button>
            {activeId && (
              <ConfirmAction title={`Delete "${name}"?`} body="This brand kit is removed for good. Projects already made keep their look." confirmLabel="Delete" onConfirm={remove}
                buttonClass="btn-ghost hover:border-magenta/40 hover:text-magenta"><TrashIcon width="15" height="15" /> Delete</ConfirmAction>
            )}
            {msg && <p className={`text-sm ${msg.ok ? "text-pine" : "text-magenta"}`}>{msg.text}</p>}
          </div>
        </section>

        {/* live preview */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="card p-5">
            <p className="label flex items-center gap-1.5"><EyeIcon width="12" height="12" className="text-clay" /> Live preview</p>
            <CaptionPreview c={cfg} wm={wm} overlays={overlaysLocked ? null : overlays} />
            <p className="mt-4 text-center text-xs text-ink-400">Preview is approximate; the exported clip is rendered by the engine with these exact settings.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
