import { useEffect, useState } from "react";
import { api, useEventStream } from "../api.js";
import { timeAgo } from "../components/ProjectTile.jsx";
import { ExternalIcon, RefreshIcon, Spinner, StopIcon, ShareIcon, CalendarIcon } from "../components/Icons.jsx";

const PLATFORM = {
  youtube: ["YouTube", "bg-[#FF0033] text-white", "YT"],
  tiktok: ["TikTok", "bg-ink text-white", "TT"],
  instagram: ["Instagram", "bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white", "IG"],
  facebook: ["Facebook", "bg-[#1877F2] text-white", "FB"],
};

export function PlatformBadge({ platform, small = false }) {
  const [label, cls, short] = PLATFORM[platform] || [platform, "bg-cream-200 text-ink", "?"];
  return (
    <span title={label} className={`inline-grid shrink-0 place-items-center rounded-md font-bold ${cls} ${small ? "h-5 w-5 text-[9px]" : "h-9 w-9 text-xs"}`}>
      {short}
    </span>
  );
}

const STATUS = {
  scheduled: ["Scheduled", "border-line bg-cream-100 text-ink-600"],
  queued: ["Queued", "border-line bg-cream-100 text-ink-600"],
  uploading: ["Uploading", "border-clay/30 bg-clay-100 text-clay-600"],
  processing: ["Processing", "border-clay/30 bg-clay-100 text-clay-600"],
  retrying: ["Retrying", "border-honey/40 bg-honey/15 text-ink-700"],
  published: ["Published", "border-pine/25 bg-pine-100 text-pine"],
  scheduled_remote: ["Scheduled", "border-pine/25 bg-pine-100 text-pine"],
  inbox: ["In TikTok drafts", "border-pine/25 bg-pine-100 text-pine"],
  failed: ["Failed", "border-clay/30 bg-clay-100 text-clay-600"],
  canceled: ["Canceled", "border-line bg-cream-100 text-ink-400"],
};

export function PublishStatus({ status }) {
  const [label, cls] = STATUS[status] || [status, "border-line"];
  return (
    <span className={`badge ${cls}`}>
      {["uploading", "processing"].includes(status) && <Spinner width="10" height="10" />}
      {label}
    </span>
  );
}

function JobRow({ j }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const act = async (fn) => {
    setBusy(true);
    try { await fn(); } catch (e) { alert(e.message); } finally { setBusy(false); }
  };
  return (
    <li className="card animate-slide-in p-4">
      <div className="flex flex-wrap items-center gap-3">
        <PlatformBadge platform={j.platform} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{j.title || j.clipTitle}</p>
          <p className="truncate text-xs text-ink-400">
            {j.accountName} · <a className="hover:text-clay" href={`#/p/${j.projectId}`}>{j.clipId}</a> · {timeAgo(j.createdAt)}
            {j.scheduleAt && <> · <CalendarIcon width="11" height="11" className="inline" /> {new Date(j.scheduleAt).toLocaleString()}</>}
          </p>
        </div>
        <PublishStatus status={j.status} />
        {j.result?.url && (
          <a href={j.result.url} target="_blank" rel="noreferrer" className="btn-ghost px-3 py-1.5 text-xs">
            View <ExternalIcon width="13" height="13" />
          </a>
        )}
        {["failed", "canceled"].includes(j.status) && (
          <button disabled={busy} onClick={() => act(() => api.retryPublish(j.id))} className="btn-ghost px-3 py-1.5 text-xs">
            <RefreshIcon width="13" height="13" /> Retry
          </button>
        )}
        {["scheduled", "queued", "retrying"].includes(j.status) && (
          <button disabled={busy} onClick={() => act(() => api.cancelPublish(j.id))} className="btn-ghost px-3 py-1.5 text-xs">
            <StopIcon width="13" height="13" /> Cancel
          </button>
        )}
        <button onClick={() => setOpen((v) => !v)} className="text-xs font-medium text-ink-400 hover:text-ink">{open ? "Hide" : "Log"}</button>
      </div>
      {(j.error || j.result?.note) && (
        <p className={`mt-2 text-xs ${j.status === "failed" || j.status === "retrying" ? "text-clay-600" : "text-ink-500"}`}>{j.error || j.result.note}</p>
      )}
      {open && (
        <ul className="mt-3 space-y-1 border-t border-line pt-3 text-xs text-ink-500">
          {(j.history || []).map((h, i) => (
            <li key={i} className="flex gap-3"><span className="w-20 shrink-0 tabular-nums text-ink-400">{new Date(h.t).toLocaleTimeString()}</span>{h.msg}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function PublishingView() {
  const [jobs, setJobs] = useState(null);
  const [filter, setFilter] = useState("all");
  useEffect(() => {
    api.publishJobs().then(setJobs).catch(() => setJobs([]));
  }, []);
  const live = useEventStream("/api/events", {
    publish: (j) => setJobs((list) => {
      const rest = (list || []).filter((x) => x.id !== j.id);
      return [j, ...rest].sort((a, b) => b.createdAt - a.createdAt);
    }),
  });

  const groups = {
    all: () => true,
    active: (j) => ["scheduled", "queued", "uploading", "processing", "retrying"].includes(j.status),
    done: (j) => ["published", "inbox", "scheduled_remote"].includes(j.status),
    failed: (j) => j.status === "failed",
  };
  const shown = (jobs || []).filter(groups[filter]);
  const counts = Object.fromEntries(Object.entries(groups).map(([k, fn]) => [k, (jobs || []).filter(fn).length]));

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Publishing</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-ink-500">
            <span className={`h-2 w-2 rounded-full ${live ? "bg-pine" : "bg-ink-400"}`} />
            {live ? "Live queue" : "Connecting…"} · uploads retry automatically and never double-post
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {Object.keys(groups).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={`chip capitalize ${filter === f ? "chip-on" : "chip-off"}`}>
              {f} {counts[f] ? <span className="ml-1 text-ink-400">{counts[f]}</span> : null}
            </button>
          ))}
        </div>
      </div>
      {!jobs && <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>}
      {jobs && !shown.length && (
        <div className="card flex flex-col items-center p-12 text-center">
          <ShareIcon width="28" height="28" className="text-ink-400" />
          <p className="mt-3 text-ink-600">No posts here yet.</p>
          <p className="mt-1 text-sm text-ink-400">Open any clip and use the Publish tab.</p>
        </div>
      )}
      <ul className="grid gap-3 xl:grid-cols-2">{shown.map((j) => <JobRow key={j.id} j={j} />)}</ul>
    </div>
  );
}
