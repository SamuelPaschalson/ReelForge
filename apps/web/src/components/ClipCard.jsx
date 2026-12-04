import { PlayIcon, DownloadIcon, GaugeIcon, ClockIcon } from "./Icons.jsx";
import { withToken } from "../api.js";
import { gatedDownload } from "../auth.js";
import PlatformIcon from "./PlatformIcon.jsx";

export function fmtDuration(s) {
  if (s == null) return "";
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

const ASPECT_CLASS = { "9:16": "aspect-[9/16]", "4:5": "aspect-[4/5]", "1:1": "aspect-square", "16:9": "aspect-video", original: "aspect-video" };

const PLATFORM_NAME = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook" };

// Small platform marks for where this clip has gone out.
function PostedBadges({ posted }) {
  if (!posted?.length) return null;
  return (
    <div className="absolute right-2.5 top-2.5 flex -space-x-1.5">
      {posted.map((p) => {
        const name = PLATFORM_NAME[p.platform] || p.platform;
        const label = p.state === "posted" ? `Posted to ${name}` : p.state === "scheduled" ? `Scheduled on ${name}` : `Posting to ${name}…`;
        const icon = <PlatformIcon platform={p.platform} size={22} title={label} className={`shadow ring-2 ring-black/30 ${p.state === "posted" ? "" : "opacity-60 grayscale-[40%]"}`} />;
        return p.state === "posted" && p.url ? (
          <a key={p.platform} href={p.url} target="_blank" rel="noreferrer" aria-label={label} onClick={(e) => e.stopPropagation()}
            className="relative transition hover:z-10 hover:-translate-y-0.5">{icon}</a>
        ) : (
          <span key={p.platform} className="relative" aria-label={label}>{icon}</span>
        );
      })}
    </div>
  );
}

export default function ClipCard({ clip, index, onOpen, posted }) {
  const score = clip.score != null ? Math.round(clip.score * 100) : null;
  return (
    <div
      className="group relative animate-pop-in self-start overflow-hidden rounded-xl2 border border-line bg-cream-100 shadow-soft transition hover:shadow-lift"
      style={{ animationDelay: `${Math.min(index, 8) * 60}ms` }}
    >
      <button onClick={() => onOpen(clip)} className={`block w-full ${ASPECT_CLASS[clip.aspect] || "aspect-[9/16]"}`}>
        {clip.thumbUrl ? (
          <img
            src={withToken(clip.thumbUrl)}
            alt={clip.title || clip.id}
            loading="lazy"
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="skeleton h-full w-full" />
        )}

        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          {clip.partIndex && (
            <span className="rounded-full bg-clay px-2.5 py-1 text-[11px] font-extrabold text-white shadow">Part {clip.partIndex}/{clip.partTotal}</span>
          )}
          {!clip.partIndex && score != null && (
            <span title="Score rates how well a clip stands on its own (a strong opening, a complete thought, a clean cut). It doesn't predict views: any clip can be the one that takes off." className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">
              <GaugeIcon width="13" height="13" className="text-clay-300" />
              {score}
            </span>
          )}
          {index === 0 && !clip.filler && !clip.partIndex && (
            <span className="rounded-full bg-clay px-2.5 py-1 text-[11px] font-semibold text-white">Top pick</span>
          )}
          {clip.filler && (
            <span className="rounded-full bg-honey px-2.5 py-1 text-[11px] font-bold text-ink" title="Added because you asked for the full count">Extra pick</span>
          )}
          {clip.captionLang && (
            <span className="rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-bold uppercase text-white backdrop-blur">{clip.captionLang}</span>
          )}
        </div>

        <span className="absolute inset-0 grid place-items-center opacity-0 transition group-hover:opacity-100">
          <span className="grid h-14 w-14 scale-90 place-items-center rounded-full bg-clay text-white shadow-clay transition group-hover:scale-100">
            <PlayIcon width="24" height="24" />
          </span>
        </span>

        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent p-3.5 text-left">
          <p className="line-clamp-2 text-sm font-bold leading-snug text-white">
            {clip.title || `Clip ${index + 1}${clip.transcript ? `: “${clip.transcript.trim().split(/\s+/).slice(0, 6).join(" ")}…”` : ""}`}
          </p>
          <div className="mt-1 flex items-center gap-1 text-[11px] text-white/70">
            <ClockIcon width="12" height="12" />
            {fmtDuration(clip.duration)}
            {clip.warnings?.length > 0 && <span className="ml-1 rounded bg-honey/80 px-1 text-[10px] text-ink" title={clip.warnings.join("; ")}>check</span>}
          </div>
        </div>
      </button>

      <PostedBadges posted={posted} />

      <a
        href={withToken(clip.downloadUrl)}
        className={`absolute right-3 ${posted?.length ? "top-12" : "top-3"} grid h-9 w-9 place-items-center rounded-full bg-black/50 text-white opacity-0 backdrop-blur transition hover:bg-clay group-hover:opacity-100`}
        title="Download"
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); gatedDownload(withToken(clip.downloadUrl)); }}
      >
        <DownloadIcon width="17" height="17" />
      </a>
    </div>
  );
}
