// ReelForge wordmark — a clay "spark" mark on the warm canvas.
export default function Logo({ onClick, className = "" }) {
  return (
    <button
      onClick={onClick}
      className={`group flex items-center gap-2.5 text-ink transition hover:opacity-90 ${className}`}
    >
      <span className="grid h-8 w-8 place-items-center rounded-[0.7rem] bg-clay text-white shadow-clay">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
          <path d="M7 4h10l-3.2 6H18l-9 10 2.6-7.5H7L7 4Z" fill="currentColor" />
        </svg>
      </span>
      <span className="font-display text-[1.15rem] font-semibold leading-none tracking-[-0.02em]">
        Reel<span className="text-clay">Forge</span>
      </span>
    </button>
  );
}
