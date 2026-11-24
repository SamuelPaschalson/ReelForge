import { FilmIcon, Spinner } from "./Icons.jsx";
import { withToken } from "../api.js";

export const STATUS = {
  queued: ["Queued", "text-ink-500 border-line bg-cream-100"],
  running: ["Processing", "text-clay-600 border-clay/30 bg-clay-100"],
  done: ["Ready", "text-pine border-pine/25 bg-pine-100"],
  error: ["Failed", "text-clay-600 border-clay/30 bg-clay-100"],
  canceled: ["Canceled", "text-ink-500 border-line bg-cream-100"],
};

export function StatusPill({ status }) {
  const [label, cls] = STATUS[status] || STATUS.queued;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${cls}`}>
      {status === "running" && <Spinner width="12" height="12" />}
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

export default function ProjectTile({ p, index = 0 }) {
  const active = p.status === "running" || p.status === "queued";
  return (
    <a
      href={`#/p/${p.id}`}
      className="group block animate-fade-up overflow-hidden rounded-xl2 border border-line bg-paper shadow-soft transition hover:-translate-y-1 hover:shadow-lift"
      style={{ animationDelay: `${index * 40}ms` }}
    >
      <div className="relative aspect-video bg-cream-100">
        {p.thumbUrl ? (
          <img src={withToken(p.thumbUrl)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" />
        ) : (
          <div className={`grid h-full w-full place-items-center text-ink-400 ${active ? "skeleton" : ""}`}>
            <FilmIcon width="26" height="26" />
          </div>
        )}
        {active && (
          <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/10">
            <div className="h-full bg-clay transition-all duration-700" style={{ width: `${p.progress || 2}%` }} />
          </div>
        )}
      </div>
      <div className="p-3.5">
        <p className="truncate text-sm font-medium text-ink">{shortName(p.name)}</p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <StatusPill status={p.status} />
          <span className="text-xs text-ink-400">
            {p.nClips ? `${p.nClips} clips · ` : ""}{timeAgo(p.createdAt)}
          </span>
        </div>
      </div>
    </a>
  );
}
