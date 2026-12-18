import { useState } from "react";
import { CheckIcon, FilmIcon, LinkIcon, Spinner, TrashIcon, UploadIcon } from "./Icons.jsx";
import { api, withToken } from "../api.js";
import ConfirmAction from "./ConfirmAction.jsx";

export const STATUS = {
  queued: ["Queued", "text-ink-500 border-line bg-cream-100"],
  running: ["Processing", "text-clay-600 border-clay/30 bg-clay-100"],
  done: ["Ready", "text-pine border-pine/25 bg-pine-100"],
  error: ["Failed", "text-magenta border-magenta/30 bg-magenta-100"],
  waiting: ["Waiting", "text-clay-600 border-clay/30 bg-clay-100"], // the AI was busy: it tries again by itself
  canceled: ["Stopped", "text-ink-500 border-line bg-cream-100"],
};

export function StatusPill({ status }) {
  const [label, cls] = STATUS[status] || STATUS.queued;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${cls}`}>
      {status === "running" && <Spinner width="12" height="12" />}
      {status === "done" && <CheckIcon width="12" height="12" />}
      {status === "error" && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 7v6M12 17h.01" /></svg>}
      {label}
    </span>
  );
}

export const timeAgo = (t) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t).toLocaleDateString();
};

const shortName = (name = "") => {
  try {
    if (/^https?:/i.test(name)) return new URL(name).hostname.replace(/^www\./, "") + new URL(name).pathname.slice(0, 24);
  } catch { /* fall through */ }
  return name;
};

// Glass chip over the thumbnail.
const glass = "rounded-full border border-white/25 bg-black/35 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-md";

export default function ProjectTile({ p, index = 0, onDeleted }) {
  const [deleting, setDeleting] = useState(false);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState(null);
  const active = p.status === "running" || p.status === "queued";
  const failed = p.status === "error";
  const unit = p.mode === "parts" ? "part" : "clip";

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      await api.remove(p.id);
      setGone(true); // animate out, then drop from the list
      setTimeout(() => onDeleted?.(p.id), 320);
    } catch (e) {
      setError(e.message);
      setDeleting(false);
    }
  }

  return (
    <div
      className={`group relative animate-fade-up transition-all duration-300 ${gone ? "pointer-events-none scale-95 opacity-0" : ""}`}
      style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
    >
      <a
        href={`#/p/${p.id}`}
        className={`block overflow-hidden rounded-[20px] border bg-white shadow-soft ring-1 ring-transparent transition duration-300 hover:shadow-lift hover:ring-clay/20 ${failed ? "border-magenta/25" : "border-line"}`}
      >
        <div className="relative aspect-video overflow-hidden bg-night">
          {p.thumbUrl ? (
            <img src={withToken(p.thumbUrl)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.06]" />
          ) : (
            <div className="relative grid h-full w-full place-items-center overflow-hidden bg-[radial-gradient(80%_90%_at_20%_10%,rgba(108,71,255,0.55),transparent_60%),radial-gradient(70%_80%_at_90%_100%,rgba(255,45,122,0.35),transparent_60%)]">
              {active && <span aria-hidden="true" className="absolute inset-y-0 -left-1/2 w-1/2 animate-[sheen_2.2s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent" />}
              <span className={`grid h-12 w-12 place-items-center rounded-2xl border border-white/20 bg-white/10 text-white backdrop-blur ${active ? "animate-pulse" : ""}`}>
                {failed ? (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 8v5M12 16.5h.01" /><circle cx="12" cy="12" r="9" /></svg>
                ) : <FilmIcon width="22" height="22" />}
              </span>
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/25" />

          <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
            {p.mode === "parts" && <span className={glass}>Parts</span>}
            {p.aspect && <span className={glass}>{p.aspect}</span>}
          </div>
          {p.nClips > 0 && (
            <span className={`${glass} absolute bottom-3 right-3`}>{p.nClips} {unit}{p.nClips === 1 ? "" : "s"}</span>
          )}

          {active && (
            <div className="absolute inset-x-3 bottom-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-white">
                <span className="truncate pr-2">{p.message || (p.status === "queued" ? "Queued" : "Processing…")}</span>
                <span className="tabular-nums">{Math.round(p.progress || 0)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
                <div className="h-full rounded-full bg-clay transition-all duration-700" style={{ width: `${Math.max(3, p.progress || 0)}%` }} />
              </div>
            </div>
          )}
        </div>

        <div className="p-4">
          <p className="line-clamp-1 font-display text-[15px] font-bold text-ink" title={p.name}>{shortName(p.name)}</p>
          {failed && p.error && <p className="mt-1 line-clamp-1 text-xs text-magenta" title={p.error}>{p.error}</p>}
          <div className="mt-3 flex items-center justify-between gap-2">
            <StatusPill status={p.retryAt ? "waiting" : p.status} />
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-400">
              {p.sourceKind === "url" ? <LinkIcon width="12" height="12" /> : <UploadIcon width="12" height="12" />}
              {timeAgo(p.createdAt)}
            </span>
          </div>
        </div>
      </a>

      <div className={`absolute right-3 top-3 z-10 transition ${deleting ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100 sm:has-[[aria-expanded=true]]:opacity-100"}`}>
        <ConfirmAction
          title="Delete this project?"
          body={`The video${p.nClips ? ` and its ${p.nClips} ${unit}${p.nClips === 1 ? "" : "s"}` : ""} will be removed for good.${active ? " Processing stops first." : ""}`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          onConfirm={remove}
          busy={deleting}
          ariaLabel={`Delete ${p.name}`}
          buttonClass="grid h-9 w-9 place-items-center rounded-full border border-white/25 bg-black/40 text-white backdrop-blur-md transition hover:scale-105 hover:bg-magenta active:scale-95"
        >
          {!deleting && <TrashIcon width="15" height="15" />}
        </ConfirmAction>
      </div>
      {error && <p className="mt-2 text-xs font-medium text-magenta">{error}</p>}
    </div>
  );
}
