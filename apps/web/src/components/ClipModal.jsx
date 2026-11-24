import { useEffect, useMemo, useRef, useState } from "react";
import {
  XIcon, DownloadIcon, SparkIcon, ShareIcon, CaptionsIcon, CopyIcon, ArrowRight, Spinner, CalendarIcon, ExternalIcon,
} from "./Icons.jsx";
import { api, newIdempotencyKey, useEventStream, withToken } from "../api.js";
import { fmtDuration } from "./ClipCard.jsx";
import { PlatformBadge, PublishStatus } from "../views/PublishingView.jsx";

const PRIVACY_LABELS = {
  public: "Public", unlisted: "Unlisted", private: "Private",
  SELF_ONLY: "Only me", MUTUAL_FOLLOW_FRIENDS: "Friends", FOLLOWER_OF_CREATOR: "Followers", PUBLIC_TO_EVERYONE: "Everyone",
};
const PRIVACY = {
  youtube: ["private", "unlisted", "public"],
  tiktok: ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"],
};

function Details({ clip }) {
  const [copied, setCopied] = useState(false);
  const fmtT = (s) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  };
  return (
    <div className="space-y-4 text-sm">
      {clip.reason && (
        <div className="rounded-xl border border-clay/20 bg-clay-100/60 p-3">
          <p className="label flex items-center gap-1 text-clay-600"><SparkIcon width="12" height="12" /> Why this clip</p>
          <p className="text-ink-700">{clip.reason}</p>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 text-center">
        {[["Score", clip.score != null ? Math.round(clip.score * 100) : "n/a"], ["Length", fmtDuration(clip.duration)], ["From", `${fmtT(clip.start)} to ${fmtT(clip.end)}`]].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-line bg-cream-50 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-400">{k}</p>
            <p className="mt-0.5 font-medium tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      {(clip.description || clip.hashtags?.length > 0) && (
        <div>
          <p className="label">Suggested caption</p>
          <p className="text-ink-600">{clip.description} <span className="text-pine">{clip.hashtags?.join(" ")}</span></p>
          <button className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-clay" onClick={() => copy(`${clip.title || ""}\n\n${clip.description || ""}\n\n${(clip.hashtags || []).join(" ")}`.trim())}>
            <CopyIcon width="13" height="13" /> {copied ? "Copied!" : "Copy caption"}
          </button>
        </div>
      )}
      {clip.transcript && (
        <div>
          <p className="label">Transcript</p>
          <p className="max-h-32 overflow-auto rounded-xl border border-line bg-cream-50 p-3 leading-relaxed text-ink-600">{clip.transcript}</p>
        </div>
      )}
      {clip.warnings?.length > 0 && <p className="rounded-xl bg-honey/20 p-3 text-xs text-ink-600">Note: {clip.warnings.join("; ")}</p>}
      <div className="flex flex-wrap gap-2">
        <a href={withToken(clip.downloadUrl)} className="btn-primary px-5 py-2.5 text-sm"><DownloadIcon width="16" height="16" /> MP4</a>
        <a href={withToken(clip.srtUrl)} className="btn-ghost"><CaptionsIcon width="16" height="16" /> Subtitles (.srt)</a>
      </div>
    </div>
  );
}

function PublishPanel({ clip, projectId }) {
  const [data, setData] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [selected, setSelected] = useState({});
  const [title, setTitle] = useState(clip.title || "");
  const [description, setDescription] = useState(clip.description || "");
  const [hashtags, setHashtags] = useState((clip.hashtags || []).join(" "));
  const [privacy, setPrivacy] = useState({ youtube: "private", tiktok: "SELF_ONLY" });
  const [tiktokMode, setTiktokMode] = useState("draft");
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const keyRef = useRef(null);

  useEffect(() => {
    api.accounts().then(setData).catch((e) => setError(e.message));
    api.publishJobs(projectId).then((all) => setJobs(all.filter((j) => j.clipId === clip.id))).catch(() => {});
  }, [projectId, clip.id]);

  useEventStream("/api/events", {
    publish: (j) => j.projectId === projectId && j.clipId === clip.id &&
      setJobs((list) => [j, ...list.filter((x) => x.id !== j.id)].sort((a, b) => b.createdAt - a.createdAt)),
  });

  const accounts = data?.accounts || [];
  const chosen = accounts.filter((a) => selected[a.id]);
  const platforms = useMemo(() => new Set(chosen.map((a) => a.platform)), [chosen]);

  async function submit() {
    setBusy(true);
    setError(null);
    keyRef.current ||= newIdempotencyKey(); // a retried click can't double-post
    const tags = hashtags.split(/[\s,]+/).filter(Boolean).map((h) => (h.startsWith("#") ? h : `#${h}`));
    try {
      await api.publish({
        projectId,
        clipId: clip.id,
        targets: chosen.map((a) => ({
          accountId: a.id, title, description, hashtags: tags,
          privacy: PRIVACY[a.platform] ? privacy[a.platform] : undefined,
          tiktokMode: a.platform === "tiktok" ? tiktokMode : undefined,
          scheduleAt: when ? new Date(when).toISOString() : undefined,
        })),
      }, keyRef.current);
      keyRef.current = null;
      setSelected({});
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="grid place-items-center py-10 text-clay">{error ? <p className="text-sm text-clay-600">{error}</p> : <Spinner width="22" height="22" />}</div>;

  if (!accounts.length) {
    return (
      <div className="py-6 text-center text-sm">
        <p className="text-ink-600">No accounts connected yet.</p>
        <a href="#/accounts" className="btn-primary mt-4 px-5 py-2.5 text-sm">Connect YouTube, TikTok or Meta <ArrowRight width="16" height="16" /></a>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-sm">
      <div>
        <p className="label">Post to</p>
        <div className="flex flex-wrap gap-2">
          {accounts.map((a) => (
            <button key={a.id} onClick={() => setSelected((s) => ({ ...s, [a.id]: !s[a.id] }))}
              className={`chip inline-flex items-center gap-2 ${selected[a.id] ? "chip-on" : "chip-off"}`}>
              <PlatformBadge platform={a.platform} small /> {a.name}
              {a.status !== "ok" && <span className="text-[10px] text-clay-600">!</span>}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="label">Title / hook</label>
        <input className="input" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label className="label">Caption</label>
        <textarea className="input min-h-[70px]" maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div>
        <label className="label">Hashtags</label>
        <input className="input" value={hashtags} onChange={(e) => setHashtags(e.target.value)} placeholder="#shorts #podcast" />
      </div>
      {[...platforms].filter((p) => PRIVACY[p]).map((p) => (
        <div key={p}>
          <p className="label">{p === "youtube" ? "YouTube" : "TikTok"} privacy</p>
          <div className="flex flex-wrap gap-2">
            {PRIVACY[p].map((v) => (
              <button key={v} onClick={() => setPrivacy((s) => ({ ...s, [p]: v }))} className={`chip ${privacy[p] === v ? "chip-on" : "chip-off"}`}>{PRIVACY_LABELS[v]}</button>
            ))}
          </div>
        </div>
      ))}
      {platforms.has("tiktok") && (
        <div>
          <p className="label">TikTok mode</p>
          <div className="flex gap-2">
            <button onClick={() => setTiktokMode("draft")} className={`chip ${tiktokMode === "draft" ? "chip-on" : "chip-off"}`}>Send to drafts</button>
            <button onClick={() => setTiktokMode("direct")} className={`chip ${tiktokMode === "direct" ? "chip-on" : "chip-off"}`}>Post directly</button>
          </div>
        </div>
      )}
      <div>
        <label className="label flex items-center gap-1"><CalendarIcon width="12" height="12" /> Schedule (optional)</label>
        <input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} min={new Date(Date.now() + 5 * 60_000).toISOString().slice(0, 16)} />
      </div>
      {error && <p className="rounded-xl border border-magenta/30 bg-magenta-100 px-3 py-2 text-magenta">{error}</p>}
      <button onClick={submit} disabled={!chosen.length || busy} className="btn-primary w-full">
        {busy ? <Spinner width="16" height="16" /> : <ShareIcon width="16" height="16" />}
        {when ? "Schedule" : "Publish"} to {chosen.length || "…"} account{chosen.length === 1 ? "" : "s"}
      </button>

      {jobs.length > 0 && (
        <div>
          <p className="label">This clip's posts</p>
          <ul className="space-y-2">
            {jobs.map((j) => (
              <li key={j.id} className="flex animate-slide-in items-center justify-between gap-2 rounded-xl border border-line bg-cream-50 px-3 py-2">
                <span className="flex min-w-0 items-center gap-2"><PlatformBadge platform={j.platform} small /> <span className="truncate">{j.accountName}</span></span>
                <span className="flex items-center gap-2">
                  <PublishStatus status={j.status} />
                  {j.result?.url && <a href={j.result.url} target="_blank" rel="noreferrer" className="text-clay"><ExternalIcon width="15" height="15" /></a>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function ClipModal({ clip, projectId, onClose, onPrev, onNext }) {
  const [tab, setTab] = useState("details");

  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && onPrev) onPrev();
      if (e.key === "ArrowRight" && onNext) onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrev, onNext]);

  if (!clip) return null;
  const wide = clip.aspect === "16:9";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-3 backdrop-blur-sm" onClick={onClose}>
      <div
        className={`flex max-h-[94vh] w-full ${wide ? "max-w-5xl" : "max-w-4xl"} animate-pop-in flex-col overflow-hidden rounded-xl2 border border-line bg-paper shadow-lift md:flex-row`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`relative flex items-center justify-center bg-ink ${wide ? "md:w-3/5" : "md:w-[42%]"}`}>
          <video key={clip.videoUrl} src={withToken(clip.videoUrl)} poster={withToken(clip.thumbUrl) || undefined}
            controls autoPlay playsInline className="max-h-[52vh] w-full object-contain md:max-h-[94vh]" />
          {onPrev && <button onClick={onPrev} className="absolute left-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-clay" aria-label="Previous clip">‹</button>}
          {onNext && <button onClick={onNext} className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-clay" aria-label="Next clip">›</button>}
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-line p-4">
            <div className="min-w-0">
              <p className="font-display text-lg font-semibold leading-snug">{clip.title || clip.id}</p>
              <p className="mt-0.5 text-xs text-ink-400">{clip.id} · {clip.aspect} · {clip.layout || "crop"} · use ← → to browse</p>
            </div>
            <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-ink-500 hover:text-ink" aria-label="Close">
              <XIcon width="18" height="18" />
            </button>
          </div>
          <div className="flex gap-1 border-b border-line px-4">
            {[["details", "Details"], ["publish", "Publish"]].map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)}
                className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-medium transition ${tab === k ? "border-clay text-ink" : "border-transparent text-ink-400 hover:text-ink"}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {tab === "details" ? <Details clip={clip} /> : <PublishPanel key={clip.id} clip={clip} projectId={projectId} />}
          </div>
        </div>
      </div>
    </div>
  );
}
