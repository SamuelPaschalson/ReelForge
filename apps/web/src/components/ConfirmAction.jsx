import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Spinner } from "./Icons.jsx";

// A button that asks before doing something it can't undo (stop a job, delete
// a project). Opens a small animated popover; Escape or a click outside closes it.
// The popover floats above the page (portal + fixed position), so scrolling
// tables and cards with hidden overflow never clip it; it flips above the
// button when there's no room below. On phones it's a sheet along the bottom.
export default function ConfirmAction({
  children, title, body, confirmLabel = "Confirm", cancelLabel = "Keep it", onConfirm,
  tone = "danger", busy = false, disabled = false, align = "right", buttonClass = "", ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const pop = useRef(null);

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const w = 288, gap = 10, h = pop.current?.offsetHeight || 150;
    const above = r.bottom + gap + h > window.innerHeight && r.top - gap - h > 0;
    let left = align === "right" ? r.right - w : r.left;
    left = Math.max(12, Math.min(left, window.innerWidth - w - 12));
    setPos({ top: above ? r.top - gap - h : r.bottom + gap, left, above, arrow: Math.max(16, Math.min(w - 16, r.left + r.width / 2 - left)) });
  };

  useLayoutEffect(() => { if (open) place(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (btn.current?.contains(e.target) || pop.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    const onMove = () => place();
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  const danger = tone === "danger";
  const desktop = typeof window !== "undefined" && window.matchMedia?.("(min-width: 640px)").matches;

  return (
    <span className="relative inline-flex">
      <button ref={btn} type="button" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} disabled={disabled || busy}
        onClick={(e) => { stop(e); setOpen((v) => !v); }} className={buttonClass}>
        {busy ? <Spinner width="16" height="16" /> : null}
        {children}
      </button>
      {open && createPortal(
        <span ref={pop} role="dialog" aria-label={title} onClick={stop}
          style={desktop && pos ? { top: pos.top, left: pos.left, width: 288 } : undefined}
          className={`fixed z-[95] animate-pop-in rounded-2xl border border-line bg-white p-4 text-left shadow-[0_24px_60px_-20px_rgba(15,11,30,0.45)] ${desktop ? (pos?.above ? "origin-bottom" : "origin-top") : "inset-x-3 bottom-3"} ${desktop && !pos ? "invisible" : ""}`}>
          {desktop && pos && (
            <span style={{ left: pos.arrow - 6 }}
              className={`absolute h-3 w-3 rotate-45 bg-white ${pos.above ? "-bottom-[7px] border-b border-r" : "-top-[7px] border-l border-t"} border-line`} />
          )}
          <span className="flex items-start gap-3">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${danger ? "bg-magenta-100 text-magenta" : "bg-clay-100 text-clay"}`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
              </svg>
            </span>
            <span className="min-w-0">
              <span className="block font-display text-[15px] font-extrabold text-ink">{title}</span>
              {body && <span className="mt-1 block text-xs leading-relaxed text-ink-500">{body}</span>}
            </span>
          </span>
          <span className="mt-4 flex gap-2">
            <button type="button" autoFocus onClick={(e) => { stop(e); setOpen(false); }}
              className="flex-1 cursor-pointer rounded-full border border-line px-3 py-2 text-xs font-bold text-ink-600 transition hover:bg-cream-100">
              {cancelLabel}
            </button>
            <button type="button" onClick={(e) => { stop(e); setOpen(false); onConfirm?.(); }}
              className={`flex-1 cursor-pointer rounded-full px-3 py-2 text-xs font-bold text-white transition active:scale-95 ${danger ? "bg-magenta hover:bg-[#e8206a]" : "bg-clay hover:bg-clay-600"}`}>
              {confirmLabel}
            </button>
          </span>
        </span>,
        document.body,
      )}
    </span>
  );
}
