// ReelForge brand logo (assets in /public/brand, generated from apps/web/images).
//   light  -> white wordmark for dark surfaces
//   mark   -> the R + play symbol only (tight spaces)
export default function Logo({ onClick, className = "", light = false, mark = false, size = 34 }) {
  const src = mark
    ? light ? "/brand/mark.png" : "/brand/mark-dark.png"
    : light ? "/brand/logo-light.png" : "/brand/logo-dark.png";
  return (
    <button
      onClick={onClick}
      aria-label="ReelForge home"
      className={`group inline-flex shrink-0 items-center transition hover:opacity-90 ${className}`}
    >
      <img
        src={src}
        alt="ReelForge"
        style={{ height: size }}
        className="w-auto select-none transition duration-300 group-hover:scale-[1.02]"
        draggable="false"
      />
    </button>
  );
}
