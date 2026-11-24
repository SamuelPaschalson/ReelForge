import { useEffect, useState } from "react";

const POSITIONS = ["bottom", "center", "top"];
const SIZES = [["small", "S"], ["medium", "M"], ["large", "L"]];
const FONTS = ["Arial", "Impact", "Verdana", "Georgia", "Trebuchet MS", "Tahoma"];
const SWATCHES = ["#FFFFFF", "#000000", "#CB5529", "#1F4D3A", "#E2A13E", "#FACC15", "#38BDF8", "#EC4899"];

// Seed the designer from the chosen base preset so "customize" starts sensible.
const SEED = {
  bold_center: { position: "center", font: "Impact", size: "large", textColor: "#FFFFFF", outlineColor: "#000000", uppercase: true },
  clean_lower: { position: "bottom", font: "Arial", size: "medium", textColor: "#FFFFFF", outlineColor: "#000000", uppercase: false },
};

function Seg({ value, options, onChange, labels }) {
  return (
    <div className="inline-flex rounded-full border border-line bg-cream-50 p-0.5">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(o)}
          className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition ${
            value === o ? "bg-ink text-cream-50" : "text-ink-500 hover:text-ink"
          }`}
        >
          {labels ? labels[o] : o}
        </button>
      ))}
    </div>
  );
}

function Swatches({ value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {SWATCHES.map((c) => (
        <button
          key={c}
          onClick={() => onChange(c)}
          style={{ background: c }}
          className={`h-6 w-6 rounded-full border transition ${
            value?.toUpperCase() === c ? "ring-2 ring-clay ring-offset-1 ring-offset-paper border-transparent" : "border-line"
          }`}
          title={c}
        />
      ))}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-medium text-ink-500">{label}</span>
      {children}
    </div>
  );
}

export default function CaptionDesigner({ basePreset = "bold_center", preset, onChange }) {
  const [enabled, setEnabled] = useState(false);
  const [cfg, setCfg] = useState(SEED[basePreset]);

  // When a saved preset is applied from outside, load it and enable.
  useEffect(() => {
    if (preset) { setCfg({ ...SEED[basePreset], ...preset }); setEnabled(true); }
  }, [preset]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-seed when switching the base preset (while customizing).
  useEffect(() => {
    if (enabled && !preset) setCfg(SEED[basePreset]);
  }, [basePreset]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onChange(enabled ? { preset: basePreset, ...cfg } : null);
  }, [enabled, cfg, basePreset]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => setCfg((c) => ({ ...c, [k]: v }));

  return (
    <div className="rounded-xl2 border border-line bg-cream-50/70">
      <button
        onClick={() => setEnabled((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-ink"
      >
        Customize captions &amp; brand
        <span className={`relative h-5 w-9 rounded-full transition ${enabled ? "bg-clay" : "bg-line"}`}>
          <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${enabled ? "left-4" : "left-0.5"}`} />
        </span>
      </button>

      {enabled && (
        <div className="space-y-3 border-t border-line px-4 py-4">
          <Row label="Position"><Seg value={cfg.position} options={POSITIONS} onChange={(v) => set("position", v)} /></Row>
          <Row label="Size"><Seg value={cfg.size} options={SIZES.map((s) => s[0])} labels={Object.fromEntries(SIZES)} onChange={(v) => set("size", v)} /></Row>
          <Row label="Case"><Seg value={cfg.uppercase ? "upper" : "mixed"} options={["upper", "mixed"]} labels={{ upper: "UPPER", mixed: "Mixed" }} onChange={(v) => set("uppercase", v === "upper")} /></Row>
          <Row label="Font">
            <select
              value={cfg.font}
              onChange={(e) => set("font", e.target.value)}
              className="rounded-lg border border-line bg-paper px-2.5 py-1.5 text-xs text-ink focus:border-clay-300 focus:outline-none"
            >
              {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </Row>
          <div className="space-y-1.5"><span className="text-xs font-medium text-ink-500">Text color</span><Swatches value={cfg.textColor} onChange={(v) => set("textColor", v)} /></div>
          <div className="space-y-1.5"><span className="text-xs font-medium text-ink-500">Outline color</span><Swatches value={cfg.outlineColor} onChange={(v) => set("outlineColor", v)} /></div>
        </div>
      )}
    </div>
  );
}
