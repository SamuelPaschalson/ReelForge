// Real platform logos (official glyph paths from simple-icons) on each brand's
// own colour. Used everywhere a platform appears so the product looks native.
import { siFacebook, siGoogle, siInstagram, siTiktok, siYoutube } from "simple-icons";

const BRANDS = {
  youtube:   { icon: siYoutube,   label: "YouTube",   bg: "#FF0000", fg: "#FFFFFF" },
  tiktok:    { icon: siTiktok,    label: "TikTok",    bg: "#000000", fg: "#FFFFFF", ring: true },
  instagram: { icon: siInstagram, label: "Instagram", bg: "linear-gradient(45deg,#FEDA75 0%,#FA7E1E 25%,#D62976 50%,#962FBF 75%,#4F5BD5 100%)", fg: "#FFFFFF" },
  facebook:  { icon: siFacebook,  label: "Facebook",  bg: "#1877F2", fg: "#FFFFFF" },
  google:    { icon: siGoogle,    label: "Google",    bg: "#FFFFFF", fg: null },
};

export const platformLabel = (p) => BRANDS[p]?.label || p;

function Glyph({ icon, size, color }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill={color}>
      <path d={icon.path} />
    </svg>
  );
}

// Google's four-colour "G" (simple-icons ships it monochrome).
export function GoogleG({ size = 18 }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

// variant "tile": glyph on a brand-coloured rounded square (default)
// variant "mark": the glyph alone in brand colour
export default function PlatformIcon({ platform, size = 36, variant = "tile", className = "", title }) {
  const b = BRANDS[platform];
  if (!b) {
    return <span className={`inline-grid place-items-center rounded-lg bg-cream-200 text-[10px] font-bold ${className}`} style={{ width: size, height: size }}>?</span>;
  }
  if (platform === "google") return <GoogleG size={size} />;
  const glyph = Math.round(size * 0.56);
  if (variant === "mark") {
    return (
      <span className={`inline-flex ${className}`} title={title || b.label}>
        <Glyph icon={b.icon} size={size} color={`#${b.icon.hex}`} />
      </span>
    );
  }
  return (
    <span
      title={title || b.label}
      className={`inline-grid shrink-0 place-items-center ${b.ring ? "ring-1 ring-white/15" : ""} ${className}`}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.28), background: b.bg }}
    >
      <Glyph icon={b.icon} size={glyph} color={b.fg} />
    </span>
  );
}
