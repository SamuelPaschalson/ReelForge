import { useState } from "react";
import CaptionPreview, { ANIM_DESC, STYLE_LOOKS } from "./CaptionPreview.jsx";

// Where captions sit (any height) and how they animate, for any caption style.
export const CAPTION_SPOTS = [["", "Style default"], ["0.12", "Top"], ["0.3", "Upper"], ["0.5", "Middle"], ["0.7", "Lower"], ["0.86", "Bottom"]];
export const CAPTION_ANIMS = [
  ["", "Style default"], ["pop", "Pop"], ["bounce", "Bounce"], ["flip", "Flip"], ["fade", "Fade"],
  ["karaoke", "Karaoke"], ["typewriter", "Typewriter"], ["none", "None"],
];

function Chips({ items, value, onChange, onHover }) {
  return (
    <div className="flex flex-wrap gap-2" onMouseLeave={() => onHover?.(null)}>
      {items.map(([k, label]) => (
        <button key={k || "default"} type="button" onClick={() => onChange(k)} onMouseEnter={() => onHover?.(k)} onFocus={() => onHover?.(k)}
          className={`chip ${String(value ?? "") === k ? "chip-on" : "chip-off"}`}>{label}</button>
      ))}
    </div>
  );
}

// value: { y: number|null, animation: string|null }; styleId: the caption style
// (hovering a style elsewhere can pass previewStyle to show it here).
export default function CaptionPlacement({ value, onChange, styleId = "bold_center", previewStyle = null, captions = true }) {
  const y = value.y;
  const [hoverAnim, setHoverAnim] = useState(null);
  const [hoverY, setHoverY] = useState(null);
  const shownStyle = previewStyle || styleId;
  const shownAnim = hoverAnim !== null ? (hoverAnim || null) : value.animation;
  const effectiveAnim = shownAnim || STYLE_LOOKS[shownStyle]?.anim;
  const custom = y != null && !CAPTION_SPOTS.some(([k]) => k && Math.abs(Number(k) - y) < 0.005);
  return (
    <div className="flex flex-col gap-4 rounded-xl2 border border-line bg-white p-4 sm:flex-row">
      <div className="flex flex-col items-center gap-2">
        <CaptionPreview styleId={shownStyle} animation={shownAnim} y={hoverY ?? y} captions={captions} />
        <p className="max-w-[140px] text-center text-[11px] leading-snug text-ink-500">
          <b className="text-ink">{STYLE_LOOKS[shownStyle]?.label}</b>{previewStyle && previewStyle !== styleId ? " (preview)" : ""}
          <br />{ANIM_DESC[effectiveAnim] || ""}
        </p>
      </div>
      <div className="min-w-0 flex-1 space-y-4">
        <div>
          <p className="label">Caption position</p>
          <Chips items={CAPTION_SPOTS} value={custom ? "custom" : y == null ? "" : CAPTION_SPOTS.find(([k]) => k && Math.abs(Number(k) - y) < 0.005)?.[0]}
            onChange={(k) => onChange({ ...value, y: k === "" ? null : Number(k) })}
            onHover={(k) => setHoverY(k === null || k === "" ? null : Number(k))} />
          <label className="mt-3 flex items-center gap-3 text-xs font-semibold text-ink-500">
            <span className="shrink-0">Fine-tune</span>
            <input type="range" min="0.04" max="0.96" step="0.01" value={y ?? 0.62}
              onChange={(e) => onChange({ ...value, y: Number(e.target.value) })} className="w-full accent-clay" aria-label="Caption height" />
            <span className="w-10 shrink-0 text-right tabular-nums">{y == null ? "Auto" : `${Math.round(y * 100)}%`}</span>
          </label>
        </div>
        <div>
          <p className="label">Caption animation</p>
          <Chips items={CAPTION_ANIMS} value={value.animation ?? ""} onChange={(k) => onChange({ ...value, animation: k || null })}
            onHover={(k) => setHoverAnim(k)} />
          <p className="mt-1.5 text-xs text-ink-400">Hover any option to preview it on the phone.</p>
        </div>
      </div>
    </div>
  );
}
