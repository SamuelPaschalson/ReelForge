import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { useTick } from "../components/landing/HeroDemo.jsx";
import { CheckIcon, PlusIcon, Spinner, TrashIcon, EyeIcon } from "../components/Icons.jsx";

const PRESETS = [
  ["bold_center", "Bold pop"], ["karaoke", "Karaoke"], ["clean_lower", "Clean lower"], ["boxed", "Boxed"],
];
const PRESET_DEFAULTS = {
  bold_center: { position: "middle", animation: "pop", uppercase: true, boxed: false, size: "l" },
  karaoke: { position: "bottom", animation: "karaoke", uppercase: true, boxed: false, size: "l" },
  clean_lower: { position: "bottom", animation: "fade", uppercase: false, boxed: false, size: "m" },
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
function CaptionPreview({ c }) {
  const t = useTick(420);
  const words = ["THIS", "CHANGED", "EVERYTHING", "FOR", "ME"];
  const shown = c.uppercase ? words : words.map((w) => w[0] + w.slice(1).toLowerCase());
  const active = t % shown.length;
  const pos = c.position === "top" ? "top-[18%]" : c.position === "middle" ? "top-1/2 -translate-y-1/2" : "bottom-[16%]";
  const outline = `-2px -2px 0 ${c.outlineColor}, 2px -2px 0 ${c.outlineColor}, -2px 2px 0 ${c.outlineColor}, 2px 2px 0 ${c.outlineColor}, 0 3px 6px rgba(0,0,0,.45)`;
  const style = {
    fontFamily: `"${c.font}", Arial, sans-serif`,
    fontSize: SIZE_PX[c.size] || 22,
    fontWeight: 800,
    color: c.textColor,
    textShadow: c.boxed ? "none" : outline,
    background: c.boxed ? `${c.boxColor}cc` : "transparent",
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
      {c.watermark && <span className="absolute right-3 top-3 text-[10px] font-bold text-white/60">{c.watermark}</span>}
      <div className={`absolute inset-x-3 text-center ${pos}`}>
        <span key={animKey} className={`inline-block ${c.animation === "pop" ? "animate-pop-in" : c.animation === "fade" ? "animate-fade-up" : ""}`} style={style}>
          {(c.animation === "karaoke" ? shown.slice(0, 3) : shown.slice(0, 3)).map((w, i) => (
            <span key={i} style={c.animation === "karaoke" && i === active % 3 ? { color: c.highlightColor, display: "inline-block", transform: "scale(1.12)" } : undefined}>
              {w}{i < 2 ? " " : ""}
            </span>
          ))}
        </span>
      </div>
      {c.progressBar && (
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
  return (
    <div className="flex flex-wrap items-center gap-2">
      {SWATCHES.map((s) => (
        <button key={s} type="button" onClick={() => onChange(s)} aria-label={s}
          className={`h-7 w-7 rounded-full border transition hover:scale-110 ${value?.toUpperCase() === s ? "ring-2 ring-clay ring-offset-2" : "border-line"}`}
          style={{ background: s }} />
      ))}
      <label className="relative h-7 w-7 cursor-pointer overflow-hidden rounded-full border border-line" title="Custom colour"
        style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}>
        <input type="color" value={value || "#FFFFFF"} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      <code className="text-xs text-ink-400">{value}</code>
    </div>
  );
}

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
    setMsg(null);
  }

  function startNew() {
    setActiveId(null);
    setName(`Brand ${((kits || []).length || 0) + 1}`);
    setCfg(EMPTY);
    setMsg(null);
  }

  const set = (k) => (v) => setCfg((c) => ({ ...c, [k]: v }));
  const applyPreset = (preset) => setCfg((c) => ({ ...c, preset, ...PRESET_DEFAULTS[preset] }));
  const active = useMemo(() => (kits || []).find((k) => k.id === activeId), [kits, activeId]);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const payload = { ...cfg, watermark: cfg.watermark || null };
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
    if (!window.confirm(`Delete "${name}"?`)) return;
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
        <section className="card space-y-6 p-5 sm:p-7">
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label className="label">Kit name</label>
              <input className="input py-3" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            </div>
            {active && !active.isDefault && <button onClick={makeDefault} className="btn-ghost">Make default</button>}
            {active?.isDefault && <span className="badge h-fit border-pine/25 bg-pine-100 py-1.5 text-pine"><CheckIcon width="11" height="11" /> Default kit</span>}
          </div>

          <Group label="Starting style"><Seg value={cfg.preset} options={PRESETS} onChange={applyPreset} /></Group>

          <div className="grid gap-6 md:grid-cols-2">
            <Group label="Font">
              <select className="input py-2.5" value={cfg.font} onChange={(e) => set("font")(e.target.value)} style={{ fontFamily: `"${cfg.font}"` }}>
                {fonts.map((f) => <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>{f}</option>)}
              </select>
            </Group>
            <Group label="Size"><Seg value={cfg.size} options={[["s", "S"], ["m", "M"], ["l", "L"], ["xl", "XL"]]} onChange={set("size")} /></Group>
            <Group label="Position"><Seg value={cfg.position} options={[["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]]} onChange={set("position")} /></Group>
            <Group label="Animation"><Seg value={cfg.animation} options={[["pop", "Pop"], ["karaoke", "Karaoke"], ["fade", "Fade"], ["none", "None"]]} onChange={set("animation")} /></Group>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <Group label="Text colour"><ColorPick value={cfg.textColor} onChange={set("textColor")} /></Group>
            <Group label={cfg.boxed ? "Box colour" : "Outline colour"}>
              <ColorPick value={cfg.boxed ? cfg.boxColor : cfg.outlineColor} onChange={set(cfg.boxed ? "boxColor" : "outlineColor")} />
            </Group>
            <Group label="Highlight colour (karaoke word)"><ColorPick value={cfg.highlightColor} onChange={set("highlightColor")} /></Group>
            <Group label="Progress bar colour"><ColorPick value={cfg.progressColor} onChange={set("progressColor")} /></Group>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <Toggle on={cfg.uppercase} onChange={set("uppercase")} label="UPPERCASE" />
            <Toggle on={cfg.boxed} onChange={set("boxed")} label="Boxed captions" />
            <Toggle on={cfg.progressBar} onChange={set("progressBar")} label="Progress bar" />
            <Toggle on={cfg.hookTitle} onChange={set("hookTitle")} label="Hook title card" />
          </div>

          <Group label="Watermark">
            <input className="input max-w-xs py-2.5" maxLength={40} placeholder="@yourhandle" value={cfg.watermark} onChange={(e) => set("watermark")(e.target.value)} />
          </Group>

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
            <button onClick={save} disabled={busy} className="btn-primary px-6 py-3 text-sm">
              {busy ? <Spinner width="16" height="16" /> : <CheckIcon width="16" height="16" />} {activeId ? "Save changes" : "Create kit"}
            </button>
            {activeId && <button onClick={remove} className="btn-ghost hover:border-magenta/40 hover:text-magenta"><TrashIcon width="15" height="15" /> Delete</button>}
            {msg && <p className={`text-sm ${msg.ok ? "text-pine" : "text-magenta"}`}>{msg.text}</p>}
          </div>
        </section>

        {/* live preview */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="card p-5">
            <p className="label flex items-center gap-1.5"><EyeIcon width="12" height="12" className="text-clay" /> Live preview</p>
            <CaptionPreview c={cfg} />
            <p className="mt-4 text-center text-xs text-ink-400">Preview is approximate; the exported clip is rendered by the engine with these exact settings.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
