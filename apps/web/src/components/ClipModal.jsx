import { useEffect, useState } from "react";
import { XIcon, DownloadIcon, SparkIcon, ArrowRight } from "./Icons.jsx";
import PublishModal from "./PublishModal.jsx";
import ConnectedAccountsModal from "./ConnectedAccountsModal.jsx";

export default function ClipModal({ clip, projectId, onClose, onSignIn }) {
  const [publishOpen, setPublishOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!clip) return null;
  const score = clip.score != null ? Math.round(clip.score * 100) : null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-sm flex-col overflow-hidden rounded-xl2 border border-line bg-paper shadow-lift animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="relative bg-ink">
          <video src={clip.videoUrl} poster={clip.thumbUrl || undefined} controls autoPlay className="mx-auto max-h-[64vh] w-full object-contain" />
          <button onClick={onClose} className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white backdrop-blur transition hover:bg-clay">
            <XIcon width="18" height="18" />
          </button>
        </div>
        <div className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{clip.title || clip.id}</p>
              {score != null && (
                <span className="mt-1 inline-flex items-center gap-1 text-xs text-ink-500">
                  <SparkIcon width="12" height="12" className="text-clay" /> Virality {score}
                </span>
              )}
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <a href={clip.downloadUrl} className="btn-ghost justify-center">
              <DownloadIcon width="16" height="16" /> Download
            </a>
            <button onClick={() => setPublishOpen(true)} className="btn-primary">
              Publish <ArrowRight width="16" height="16" />
            </button>
          </div>
          {clip.captionsUrl && (
            <a href={clip.captionsUrl} className="mt-2 block text-center text-xs font-medium text-ink-500 hover:text-clay">
              Download captions (.srt)
            </a>
          )}
        </div>
      </div>

      {publishOpen && (
        <PublishModal
          projectId={projectId}
          clipKey={clip.id}
          clipTitle={clip.title}
          onClose={() => setPublishOpen(false)}
          onManageAccounts={() => { setPublishOpen(false); setAccountsOpen(true); }}
        />
      )}
      {accountsOpen && (
        <ConnectedAccountsModal onClose={() => setAccountsOpen(false)} onSignIn={() => { setAccountsOpen(false); onSignIn?.(); }} />
      )}
    </div>
  );
}
