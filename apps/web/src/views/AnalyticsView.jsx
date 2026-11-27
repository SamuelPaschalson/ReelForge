import { useEffect, useState } from "react";
import { api, withToken } from "../api.js";
import PlatformIcon, { platformLabel } from "../components/PlatformIcon.jsx";
import { FilmIcon, Spinner } from "../components/Icons.jsx";

function Stat({ label, value, hint }) {
  return (
    <div className="card p-5">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-400">{hint}</p>}
    </div>
  );
}

const SERIES = [
  ["clips", "Clips", "#6C47FF"],
  ["projects", "Projects", "#FF2D7A"],
  ["posts", "Posts", "#FFA41B"],
];

function ActivityChart({ series }) {
  const [metric, setMetric] = useState("clips");
  const color = SERIES.find(([k]) => k === metric)[2];
  const max = Math.max(1, ...series.map((d) => d[metric]));
  const total = series.reduce((a, d) => a + d[metric], 0);
  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">Activity</h2>
          <p className="text-sm text-ink-400">{total} {metric} in this period</p>
        </div>
        <div className="flex gap-2">
          {SERIES.map(([k, l]) => (
            <button key={k} onClick={() => setMetric(k)} className={`chip ${metric === k ? "chip-on" : "chip-off"}`}>{l}</button>
          ))}
        </div>
      </div>
      <div className="mt-6 flex h-44 items-end gap-[3px]" role="img" aria-label={`${metric} per day`}>
        {series.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end">
            <div className="w-full rounded-t-md transition-all duration-500 group-hover:opacity-80"
              style={{ height: `${d[metric] ? Math.max(6, (100 * d[metric]) / max) : 2}%`, background: d[metric] ? color : "#E2DEF0" }} />
            <span className="pointer-events-none absolute -top-8 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[11px] font-semibold text-white group-hover:block">
              {d[metric]} · {new Date(d.day).toLocaleDateString([], { month: "short", day: "numeric" })}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-ink-400">
        <span>{new Date(series[0].day).toLocaleDateString([], { month: "short", day: "numeric" })}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

export default function AnalyticsView() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setData(null);
    api.analytics(days).then(setData).catch((e) => setError(e.message));
  }, [days]);

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="mt-1 text-ink-500">What you've made and where it went.</p>
        </div>
        <div className="flex gap-2">
          {[7, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`chip ${days === d ? "chip-on" : "chip-off"}`}>{d} days</button>
          ))}
        </div>
      </div>
      {error && <p className="text-magenta">{error}</p>}
      {!data ? (
        <div className="grid place-items-center py-32 text-clay"><Spinner width="28" height="28" /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <Stat label="Projects" value={data.totals.projects} hint={`${data.totals.completed} completed`} />
            <Stat label="Clips made" value={data.totals.clips} hint={`${data.totals.clipMinutes} min of clips`} />
            <Stat label="Video processed" value={`${data.totals.sourceMinutes}m`} hint="Long-form minutes" />
            <Stat label="Avg. clip score" value={data.totals.avgScore ?? "–"} hint="How well clips stand alone, not a view forecast" />
            <Stat label="Posts" value={data.totals.posts} hint={`${data.publishing.published} published · ${data.publishing.scheduled} scheduled`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <ActivityChart series={data.series} />
            <div className="card p-5 sm:p-6">
              <h2 className="font-display text-lg font-bold">Publishing by platform</h2>
              {Object.keys(data.publishing.platforms).length === 0 ? (
                <div className="mt-6 text-sm text-ink-500">
                  Nothing published yet. Open a clip and use <b>Publish</b> to post it.
                  <div className="mt-4 flex gap-2">{["youtube", "tiktok", "instagram", "facebook"].map((p) => <PlatformIcon key={p} platform={p} size={32} />)}</div>
                </div>
              ) : (
                <ul className="mt-5 space-y-4">
                  {Object.entries(data.publishing.platforms).map(([pl, v]) => {
                    const total = v.published + v.scheduled + v.failed || 1;
                    return (
                      <li key={pl}>
                        <div className="flex items-center gap-3">
                          <PlatformIcon platform={pl} size={32} />
                          <span className="flex-1 font-semibold">{platformLabel(pl)}</span>
                          <span className="text-sm tabular-nums text-ink-500">{v.published} published</span>
                        </div>
                        <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-cream-200">
                          <div className="bg-pine" style={{ width: `${(100 * v.published) / total}%` }} />
                          <div className="bg-honey" style={{ width: `${(100 * v.scheduled) / total}%` }} />
                          <div className="bg-magenta" style={{ width: `${(100 * v.failed) / total}%` }} />
                        </div>
                        <p className="mt-1 text-[11px] text-ink-400">{v.scheduled} scheduled · {v.failed} failed</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <div className="card p-5 sm:p-6">
            <h2 className="font-display text-lg font-bold">Top clips</h2>
            {data.topClips.length === 0 ? (
              <p className="mt-3 text-sm text-ink-500">Your best clips will show up here once you've made some.</p>
            ) : (
              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                {data.topClips.map((c) => (
                  <a key={`${c.projectId}-${c.clipId}`} href={`#/p/${c.projectId}`} className="group block overflow-hidden rounded-xl2 border border-line bg-cream-100 transition hover:shadow-lift">
                    <div className="relative aspect-[9/16]">
                      {c.thumbUrl ? <img src={withToken(c.thumbUrl)} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-ink-400"><FilmIcon width="22" height="22" /></div>}
                      <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-bold text-white">Score {c.score}</span>
                    </div>
                    <div className="px-2.5 pb-3 pt-2.5">
                      <p className="line-clamp-2 text-xs font-semibold leading-snug text-ink" title={c.title}>{c.title}</p>
                      {c.projectTitle && <p className="mt-1 truncate text-[11px] text-ink-400" title={c.projectTitle}>{c.projectTitle}</p>}
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
          <p className="text-center text-xs text-ink-400">Views, watch time and followers from each platform will appear here once platform analytics are connected.</p>
        </div>
      )}
    </div>
  );
}
