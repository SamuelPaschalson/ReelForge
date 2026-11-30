import { useEffect, useRef, useState } from "react";
import { Spinner } from "./Icons.jsx";

// A button that asks before doing something it can't undo (stop a job, delete
// a project). Opens a small animated popover; Escape or a click outside closes it.
export default function ConfirmAction({
  children, title, body, confirmLabel = "Confirm", cancelLabel = "Keep it", onConfirm,
  tone = "danger", busy = false, disabled = false, align = "right", buttonClass = "", ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  const danger = tone === "danger";

  return (
    <span ref={ref} className="relative inline-flex">
      <button type="button" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} disabled={disabled || busy}
        onClick={(e) => { stop(e); setOpen((v) => !v); }} className={buttonClass}>
        {busy ? <Spinner width="16" height="16" /> : null}
        {children}
      </button>
      {open && (
        <span role="dialog" aria-label={title} onClick={stop}
          // phones: a sheet along the bottom of the screen (a popover would run off the edge)
          className={`fixed inset-x-3 bottom-3 z-[80] animate-pop-in rounded-2xl border border-line bg-white p-4 text-left shadow-[0_24px_60px_-20px_rgba(15,11,30,0.45)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-[calc(100%+10px)] sm:z-50 sm:w-72 sm:origin-top ${align === "right" ? "sm:right-0" : "sm:left-0"}`}>
          <span className={`absolute -top-[7px] hidden h-3 w-3 rotate-45 border-l border-t border-line bg-white sm:block ${align === "right" ? "right-5" : "left-5"}`} />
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
            <button type="button" onClick={(e) => { stop(e); setOpen(false); }}
              className="flex-1 rounded-full border border-line px-3 py-2 text-xs font-bold text-ink-600 transition hover:bg-cream-100">
              {cancelLabel}
            </button>
            <button type="button" onClick={(e) => { stop(e); setOpen(false); onConfirm?.(); }}
              className={`flex-1 rounded-full px-3 py-2 text-xs font-bold text-white transition active:scale-95 ${danger ? "bg-magenta hover:bg-[#e8206a]" : "bg-clay hover:bg-clay-600"}`}>
              {confirmLabel}
            </button>
          </span>
        </span>
      )}
    </span>
  );
}
