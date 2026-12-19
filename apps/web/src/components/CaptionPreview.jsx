import { useEffect, useState } from "react";

// A live, looping preview of how captions will look: style, position and
// animation. Mirrors the engine's presets (engine/reelforge/styles.py) closely
// enough to choose by eye; the export is rendered by the engine itself.

export const STYLE_LOOKS = {
  bold_center: { label: "Bold pop", color: "#FFFFFF", stroke: "#000", size: 19, upper: true, y: 0.5, anim: "pop", words: 3, desc: "Big, centred, punchy: the classic short-form look." },
  karaoke: { label: "Karaoke", color: "#FFFFFF", stroke: "#000", hi: "#FFA41B", size: 18, upper: true, y: 0.74, anim: "karaoke", words: 4, desc: "Each word lights up as it's spoken." },
  clean_lower: { label: "Clean lower", color: "#FFFFFF", stroke: "#000", thin: true, size: 14, y: 0.88, anim: "fade", words: 7, weight: 700, desc: "Subtle subtitles near the bottom, mixed case." },
  boxed: { label: "Boxed", color: "#FFFFFF", box: "rgba(0,0,0,.6)", size: 14, y: 0.86, anim: "fade", words: 8, weight: 700, desc: "Text on a dark box: readable on busy footage." },
  bold_yellow: { label: "Bold yellow", color: "#FFE100", stroke: "#000", hi: "#FFFFFF", size: 17, upper: true, y: 0.5, anim: "pop", words: 2, desc: "High-energy yellow, two words at a time." },
  neon: { label: "Neon", color: "#00E5FF", stroke: "#0B2A60", glow: "0 0 10px rgba(0,229,255,.9)", hi: "#FF2D7A", size: 18, upper: true, y: 0.76, anim: "karaoke", words: 4, desc: "Glowing cyan with a pink word highlight." },
  minimal: { label: "Minimal", color: "#FFFFFF", stroke: "rgba(0,0,0,.6)", thin: true, size: 12, y: 0.14, anim: "fade", words: 8, weight: 600, desc: "Small and quiet at the top: lets the video breathe." },
  impact: { label: "Impact", color: "#FFFFFF", stroke: "#000", font: "Impact, 'Arial Black', sans-serif", size: 21, upper: true, y: 0.5, anim: "pop", words: 2, weight: 400, desc: "Huge Impact letters, one or two words at a time." },
};

export const ANIM_DESC = {
  pop: "Each line pops in with a quick zoom.",
  bounce: "Lines spring in with a little overshoot.",
  flip: "Lines tip forward into place.",
  fade: "Lines fade gently in and out.",
  karaoke: "The current word lights up as it's spoken.",
  typewriter: "Words appear one at a time.",
  none: "Captions simply appear, no animation.",
};

const SAMPLE = "this changed everything for me the moment i started posting every day".split(" ");
const WORD_MS = 380;

function useLoop(ms) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    const id = setInterval(() => setT((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return t;
}

// Caption size against the style's own (the engine uses the same multiples).
export const CAPTION_SIZES = [["s", "Small", 0.8], ["m", "Normal", 1], ["l", "Large", 1.2], ["xl", "Extra large", 1.4]];
export const sizeScale = (id) => CAPTION_SIZES.find(([k]) => k === id)?.[2] || 1;

export default function CaptionPreview({ styleId = "bold_center", animation = null, y = null, size = "md", captions = true, textSize = "m" }) {
  const look = STYLE_LOOKS[styleId] || STYLE_LOOKS.bold_center;
  const anim = animation || look.anim;
  const pos = y ?? look.y;
  const t = useLoop(WORD_MS);
  const per = look.words;
  const cues = Math.ceil(SAMPLE.length / per);
  const cueIdx = Math.floor(t / per) % cues;
  const inCue = t % per;
  const words = SAMPLE.slice(cueIdx * per, cueIdx * per + per).map((w) => (look.upper ? w.toUpperCase() : w));
  const w = size === "sm" ? 104 : 132;
  const scale = (w / 132) * sizeScale(textSize);

  const text = {
    fontFamily: look.font || "'Arial Black', Arial, sans-serif",
    fontWeight: look.weight ?? 900,
    fontSize: look.size * scale,
    lineHeight: 1.1,
    color: look.color,
    // Outline drawn behind the letters (paint-order) and scaled to the text,
    // so small previews stay crisp instead of the stroke eating the fill.
    WebkitTextStroke: look.stroke && !look.box ? `${Math.max(0.8, look.size * scale * (look.thin ? 0.05 : 0.16)).toFixed(1)}px ${look.stroke}` : undefined,
    paintOrder: "stroke fill",
    whiteSpace: "normal",
    overflowWrap: "normal",
    textShadow: [look.glow, look.box ? null : "0 2px 4px rgba(0,0,0,.45)"].filter(Boolean).join(", ") || undefined,
    background: look.box || undefined,
    padding: look.box ? "2px 6px" : undefined,
    borderRadius: look.box ? 4 : undefined,
  };
  const enter = { pop: "rf-cap-pop", bounce: "rf-cap-bounce", flip: "rf-cap-flip", fade: "rf-cap-fade" }[anim] || "";

  return (
    <div className="relative shrink-0 overflow-hidden rounded-[18px] border-[3px] border-ink bg-[radial-gradient(90%_70%_at_50%_30%,#3b2e7a,#0b0720)] shadow-lift"
      style={{ width: w, aspectRatio: "9 / 16" }} aria-hidden="true">
      <span className="absolute left-1/2 top-[30%] h-[22%] w-[38%] -translate-x-1/2 rounded-full bg-white/20" />
      <span className="absolute bottom-0 left-1/2 h-[30%] w-[64%] -translate-x-1/2 rounded-t-full bg-white/12" />
      {captions && (
        <div className="absolute inset-x-2 -translate-y-1/2 text-center transition-[top] duration-300" style={{ top: `${pos * 100}%` }}>
          <span key={`${cueIdx}-${anim}-${styleId}`} className={`inline-block ${enter}`} style={{ perspective: 300 }}>
            <span style={text}>
              {words.map((word, i) => {
                const hidden = anim === "typewriter" && i > inCue;
                const lit = anim === "karaoke" && i === inCue;
                return (
                  <span key={i} style={{ opacity: hidden ? 0 : 1, color: lit ? (look.hi || "#FFA41B") : undefined, display: "inline-block", transform: lit ? "scale(1.12)" : "none", transition: "transform .12s, color .12s" }}>
                    {word}{i < words.length - 1 ? " " : ""}
                  </span>
                );
              })}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
