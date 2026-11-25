// Where captions sit (any height) and how they animate, for any caption style.
export const CAPTION_SPOTS = [["", "Style default"], ["0.12", "Top"], ["0.3", "Upper"], ["0.5", "Middle"], ["0.7", "Lower"], ["0.86", "Bottom"]];
export const CAPTION_ANIMS = [
  ["", "Style default"], ["pop", "Pop"], ["bounce", "Bounce"], ["flip", "Flip"], ["fade", "Fade"],
  ["karaoke", "Karaoke"], ["typewriter", "Typewriter"], ["none", "None"],
];

function Chips({ items, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(([k, label]) => (
        <button key={k || "default"} type="button" onClick={() => onChange(k)}
          className={`chip ${String(value ?? "") === k ? "chip-on" : "chip-off"}`}>{label}</button>
      ))}
    </div>
  );
}

// value: { y: number|null, animation: string|null }
export default function CaptionPlacement({ value, onChange }) {
  const y = value.y;
  const custom = y != null && !CAPTION_SPOTS.some(([k]) => k && Math.abs(Number(k) - y) < 0.005);
  return (
    <div className="flex flex-col gap-4 rounded-xl2 border border-line bg-white p-4 sm:flex-row">
      <div className="relative aspect-[9/16] w-[92px] shrink-0 overflow-hidden rounded-[16px] border-[3px] border-ink bg-[radial-gradient(90%_70%_at_50%_30%,#3b2e7a,#0b0720)]" aria-hidden="true">
        <span className="absolute left-1/2 top-[34%] h-7 w-7 -translate-x-1/2 rounded-full bg-white/25" />
        <span className="absolute bottom-[30%] left-1/2 h-10 w-14 -translate-x-1/2 rounded-t-full bg-white/15" />
        <span className="absolute inset-x-2 -translate-y-1/2 rounded bg-white/90 py-1 text-center text-[8px] font-extrabold text-ink transition-all duration-300"
          style={{ top: `${(y ?? 0.62) * 100}%`, opacity: y == null ? 0.45 : 1 }}>YOUR CAPTION</span>
      </div>
      <div className="min-w-0 flex-1 space-y-4">
        <div>
          <p className="label">Caption position</p>
          <Chips items={CAPTION_SPOTS} value={custom ? "custom" : y == null ? "" : CAPTION_SPOTS.find(([k]) => k && Math.abs(Number(k) - y) < 0.005)?.[0]}
            onChange={(k) => onChange({ ...value, y: k === "" ? null : Number(k) })} />
          <label className="mt-3 flex items-center gap-3 text-xs font-semibold text-ink-500">
            <span className="shrink-0">Fine-tune</span>
            <input type="range" min="0.04" max="0.96" step="0.01" value={y ?? 0.62}
              onChange={(e) => onChange({ ...value, y: Number(e.target.value) })} className="w-full accent-clay" aria-label="Caption height" />
            <span className="w-10 shrink-0 text-right tabular-nums">{y == null ? "Auto" : `${Math.round(y * 100)}%`}</span>
          </label>
        </div>
        <div>
          <p className="label">Caption animation</p>
          <Chips items={CAPTION_ANIMS} value={value.animation ?? ""} onChange={(k) => onChange({ ...value, animation: k || null })} />
        </div>
      </div>
    </div>
  );
}
