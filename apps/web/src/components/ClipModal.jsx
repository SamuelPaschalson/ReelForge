import { useEffect } from "react";
import { XIcon, DownloadIcon, SparkIcon } from "./Icons.jsx";

export default function ClipModal({ clip, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!clip) return null;
  const score = clip.score != null ? Math.round(clip.score * 100) : null;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-sm flex-col overflow-hidden rounded-xl2 border border-line bg-paper shadow-lift animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative bg-ink">
          <video
            src={clip.videoUrl}
            poster={clip.thumbUrl || undefined}
            controls
            autoPlay
            className="mx-auto max-h-[70vh] w-full object-contain"
          />
          <button
            onClick={onClose}
            className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white backdrop-blur transition hover:bg-clay"
          >
            <XIcon width="18" height="18" />
          </button>
        </div>
        <div className="flex items-start justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink">{clip.title || clip.id}</p>
            {score != null && (
              <span className="mt-1 inline-flex items-center gap-1 text-xs text-ink-500">
                <SparkIcon width="12" height="12" className="text-clay" /> score {score}
              </span>
            )}
          </div>
          <a href={clip.downloadUrl} className="btn-ghost shrink-0">
            <DownloadIcon width="16" height="16" /> Download
          </a>
        </div>
      </div>
    </div>
  );
}
