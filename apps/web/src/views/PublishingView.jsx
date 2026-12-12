import { useEffect, useMemo, useState } from "react";
import { api, useLiveEvents } from "../api.js";
import PlatformIcon from "../components/PlatformIcon.jsx";
import { ExternalIcon, RefreshIcon, Spinner, StopIcon, ShareIcon, CalendarIcon } from "../components/Icons.jsx";

export function PlatformBadge({ platform, small = false }) {
  return <PlatformIcon platform={platform} size={small ? 20 : 36} />;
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

// Claims the user saw on a post (Content ID or a manual claim), tracked by hand.
const CLAIMS = {
  claimed: ["Claimed", "Claim received, not disputed yet", "border-honey/40 bg-honey/15 text-ink-700"],
  disputed: ["Disputed", "Dispute sent, waiting on the claimant (up to 30 days on YouTube)", "border-clay/30 bg-clay-100 text-clay-600"],
  released: ["Claim released", "The claimant dropped the claim", "border-pine/25 bg-pine-100 text-pine"],
  upheld: ["Claim upheld", "The claimant kept the claim after the dispute", "border-magenta/30 bg-magenta-100 text-magenta"],
  accepted: ["Claim accepted", "You accepted the claim (ads go to the owner)", "border-line bg-cream-100 text-ink-600"],
  removed: ["Removed", "The video was taken down", "border-magenta/30 bg-magenta-100 text-magenta"],
};
const OPEN_CLAIM = (j) => j.claim && ["claimed", "disputed"].includes(j.claim.status);

function ClaimForm({ j, onClose }) {
  const [status, setStatus] = useState(j.claim?.status || "claimed");
  const [by, setBy] = useState(j.claim?.by || "");
  const [note, setNote] = useState(j.claim?.note || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const save = async (body) => {
    setBusy(true);
    setErr(null);
    try { await api.setClaim(j.id, body); onClose(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="ml-[48px] mt-3 grid animate-fade-up gap-3 rounded-xl bg-cream-50 p-3.5 text-sm">
      <div>
        <p className="label">What happened?</p>
        <div className="flex flex-wrap gap-2">
          {Object.entries(CLAIMS).map(([k, [label, hint]]) => (
            <button key={k} type="button" title={hint} onClick={() => setStatus(k)} className={`chip ${status === k ? "chip-on" : "chip-off"}`}>{label}</button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-ink-400">{CLAIMS[status][1]}.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input value={by} onChange={(e) => setBy(e.target.value.slice(0, 120))} placeholder="Claimed by (e.g. the studio's name)" className="input w-full" aria-label="Claimed by" />
        <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 400))} placeholder="Note (optional)" className="input w-full" aria-label="Note" />
      </div>
      {status === "claimed" && j.projectId && (
        <p className="text-xs text-ink-500">
          Made from a recap? Its <a href={`#/p/${j.projectId}`} className="font-semibold text-clay-600 hover:underline">Fair use report</a> has dispute text built from what the video actually does.
        </p>
      )}
      {err && <p className="text-xs text-clay-600">{err}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} onClick={() => save({ status, by, note })} className="btn-primary px-4 py-2 text-xs">{busy ? <Spinner width="12" height="12" /> : null} Save</button>
        <button disabled={busy} onClick={onClose} className="btn-ghost px-4 py-2 text-xs">Cancel</button>
        {j.claim && <button disabled={busy} onClick={() => save({ status: "none" })} className="ml-auto text-xs font-semibold text-ink-400 hover:text-clay-600">Clear claim</button>}
      </div>
    </div>
  );
}

const PLATFORM_NAMES = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook" };
const WHEN = [["any", "Any time"], ["today", "Today"], ["7", "Last 7 days"], ["30", "Last 30 days"]];
const GROUPS = {
  all: () => true,
  active: (j) => ["scheduled", "queued", "uploading", "processing", "retrying"].includes(j.status),
  done: (j) => ["published", "inbox", "scheduled_remote"].includes(j.status),
  failed: (j) => j.status === "failed",
  claims: (j) => !!j.claim,
};

function dayLabel(t) {
  const d = new Date(t);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const diff = Math.round((start - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === start.getFullYear() ? undefined : "numeric" });
}

function JobRow({ j }) {
  const [open, setOpen] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [stopAll, setStopAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const act = async (fn) => {
    setBusy(true);
    setErr(null);
    try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <li className="animate-slide-in px-4 py-3 transition-colors hover:bg-cream-50">
      <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
        <PlatformBadge platform={j.platform} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" title={j.title || j.clipTitle}>
            {j.autopilot && <span className="mr-1.5 rounded-md bg-pine-100 px-1.5 py-0.5 text-[11px] font-bold text-pine">Autopilot</span>}
            {j.series?.part && <span className="mr-1.5 rounded-md bg-clay-100 px-1.5 py-0.5 text-[11px] font-bold text-clay-600">Series {j.series.part}/{j.series.total}</span>}
            {j.title || j.clipTitle}
          </p>
          <p className="truncate text-xs text-ink-400">
            {j.accountName} · <a className="hover:text-clay" href={`#/p/${j.projectId}`}>{j.clipId}</a> · {new Date(j.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            {j.scheduleAt && <> · <CalendarIcon width="11" height="11" className="inline" /> {new Date(j.scheduleAt).toLocaleString()}</>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PublishStatus status={j.status} />
          {j.claim && CLAIMS[j.claim.status] && (
            <button onClick={() => setClaimOpen((v) => !v)} title={`${CLAIMS[j.claim.status][1]}${j.claim.by ? ` · ${j.claim.by}` : ""}`}
              className={`badge ${CLAIMS[j.claim.status][2]}`}>{CLAIMS[j.claim.status][0]}</button>
          )}
          {!j.claim && ["published", "scheduled_remote", "inbox"].includes(j.status) && (
            <button onClick={() => setClaimOpen((v) => !v)} className="btn-ghost px-3 py-1.5 text-xs" title="Got a copyright claim on this post? Track it here.">Claim?</button>
          )}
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
          {j.series?.id && j.status === "scheduled" && (
            stopAll ? (
              <span className="flex items-center gap-1">
                <button disabled={busy} onClick={() => act(() => api.cancelSeries(j.series.id)).then(() => setStopAll(false))} className="rounded-full bg-magenta-100 px-3 py-1.5 text-xs font-bold text-magenta">Stop all left</button>
                <button onClick={() => setStopAll(false)} className="px-1 text-xs text-ink-400 hover:text-ink">Keep</button>
              </span>
            ) : (
              <button onClick={() => setStopAll(true)} className="px-1 text-xs font-semibold text-ink-400 hover:text-clay-600" title="Cancel every part of this series that hasn't gone out">Stop series</button>
            )
          )}
          <button onClick={() => setOpen((v) => !v)} className="w-9 text-xs font-medium text-ink-400 hover:text-ink">{open ? "Hide" : "Log"}</button>
        </div>
      </div>
      {(j.error || j.result?.note || err) && (
        <p className={`mt-1.5 pl-[48px] text-xs ${err || j.status === "failed" || j.status === "retrying" ? "text-clay-600" : "text-ink-500"}`}>{err || j.error || j.result.note}</p>
      )}
      {j.claim && (j.claim.by || j.claim.note) && !claimOpen && (
        <p className="mt-1.5 pl-[48px] text-xs text-ink-500">{[j.claim.by && `Claimed by ${j.claim.by}`, j.claim.note].filter(Boolean).join(" · ")}</p>
      )}
      {claimOpen && <ClaimForm j={j} onClose={() => setClaimOpen(false)} />}
      {open && (
        <ul className="ml-[48px] mt-3 space-y-1 border-t border-line pt-3 text-xs text-ink-500">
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
  const [q, setQ] = useState("");
  const [platform, setPlatform] = useState("");
  const [channel, setChannel] = useState("");
  const [when, setWhen] = useState("any");
  const [sort, setSort] = useState("new");
  const load = () => api.publishJobs().then(setJobs).catch(() => setJobs((j) => j || []));
  useEffect(() => { load(); }, []);
  const live = useLiveEvents({
    publish: (j) => setJobs((list) => {
      const rest = (list || []).filter((x) => x.id !== j.id);
      return [j, ...rest].sort((a, b) => b.createdAt - a.createdAt);
    }),
  }, { onOpen: load });

  const all = jobs || [];
  const platforms = useMemo(() => [...new Set(all.map((j) => j.platform))].sort(), [all]);
  const channels = useMemo(() => [...new Set(all.filter((j) => !platform || j.platform === platform).map((j) => j.accountName).filter(Boolean))].sort(), [all, platform]);
  // every filter except status, so the status counts follow the other filters
  const base = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const since = when === "any" ? 0 : when === "today" ? new Date().setHours(0, 0, 0, 0) : Date.now() - Number(when) * 86400000;
    return all.filter((j) => (!platform || j.platform === platform)
      && (!channel || j.accountName === channel)
      && j.createdAt >= since
      && (!needle || [j.title, j.clipTitle, j.accountName, j.clipId].some((x) => String(x || "").toLowerCase().includes(needle))));
  }, [all, q, platform, channel, when]);
  const counts = Object.fromEntries(Object.entries(GROUPS).map(([k, fn]) => [k, base.filter(fn).length]));
  const shown = base.filter(GROUPS[filter]).sort((a, b) => (sort === "new" ? b.createdAt - a.createdAt : a.createdAt - b.createdAt));
  const byDay = [];
  for (const j of shown) {
    const label = dayLabel(j.createdAt);
    if (!byDay.length || byDay[byDay.length - 1].label !== label) byDay.push({ label, items: [] });
    byDay[byDay.length - 1].items.push(j);
  }
  const filtered = q || platform || channel || when !== "any" || filter !== "all";
  const clear = () => { setQ(""); setPlatform(""); setChannel(""); setWhen("any"); setFilter("all"); };

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-5">
        <h1 className="page-title">Publishing</h1>
        <p className="mt-1 flex items-center gap-2 text-sm text-ink-500">
          {!live && <><Spinner width="12" height="12" /> Reconnecting… ·</>} Uploads retry automatically and never double-post
        </p>
        {all.filter(OPEN_CLAIM).length > 0 && (
          <button onClick={() => setFilter("claims")} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-honey/15 px-3 py-2 text-xs font-semibold text-ink-700 transition hover:bg-honey/25">
            {all.filter(OPEN_CLAIM).length} open claim{all.filter(OPEN_CLAIM).length === 1 ? "" : "s"} to follow up · YouTube claimants have 30 days to answer a dispute
          </button>
        )}
      </div>

      {jobs && all.length > 0 && (
        <div className="card mb-5 grid gap-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            {Object.keys(GROUPS).filter((f) => f !== "claims" || counts.claims > 0).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={`chip capitalize ${filter === f ? "chip-on" : "chip-off"}`}>
                {f} <span className="ml-1 text-ink-400">{counts[f]}</span>
              </button>
            ))}
            {filtered && <button onClick={clear} className="ml-auto text-xs font-semibold text-clay-600 hover:underline">Clear filters</button>}
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, channels or clips"
              className="input w-full" aria-label="Search posts" />
            <select value={platform} onChange={(e) => { setPlatform(e.target.value); setChannel(""); }} className="input" aria-label="Platform">
              <option value="">All platforms</option>
              {platforms.map((p) => <option key={p} value={p}>{PLATFORM_NAMES[p] || p}</option>)}
            </select>
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className="input" aria-label="Channel">
              <option value="">All channels</option>
              {channels.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={when} onChange={(e) => setWhen(e.target.value)} className="input" aria-label="Date">
              {WHEN.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="input" aria-label="Sort">
              <option value="new">Newest first</option>
              <option value="old">Oldest first</option>
            </select>
          </div>
        </div>
      )}

      {!jobs && <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>}
      {jobs && !shown.length && (
        <div className="card flex flex-col items-center p-12 text-center">
          <ShareIcon width="28" height="28" className="text-ink-400" />
          <p className="mt-3 text-ink-600">{all.length ? "Nothing matches these filters." : "No posts here yet."}</p>
          {all.length
            ? <button onClick={clear} className="mt-2 text-sm font-semibold text-clay-600 hover:underline">Clear filters</button>
            : <p className="mt-1 text-sm text-ink-400">Open any clip and use the Publish tab.</p>}
        </div>
      )}
      <div className="grid gap-5">
        {byDay.map((g) => (
          <section key={g.label}>
            <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-ink-400">
              {g.label} <span className="font-semibold normal-case tracking-normal">· {g.items.length} post{g.items.length === 1 ? "" : "s"}</span>
            </h2>
            <ul className="card divide-y divide-line overflow-hidden p-0">{g.items.map((j) => <JobRow key={j.id} j={j} />)}</ul>
          </section>
        ))}
      </div>
    </div>
  );
}
