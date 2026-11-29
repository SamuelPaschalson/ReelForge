import { useEffect, useMemo, useState } from "react";
import { authApi } from "../auth.js";
import { Spinner } from "../components/Icons.jsx";

const RANGES = [7, 30, 90, 365];
const fmt = (v) => Number(v || 0).toLocaleString();

function Metric({ label, value, note }) {
  return <article className="card min-w-0 p-5"><p className="text-xs font-bold uppercase tracking-wider text-ink-400">{label}</p><p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-ink">{fmt(value)}</p>{note && <p className="mt-1 text-xs text-ink-400">{note}</p>}</article>;
}

function RankedList({ title, rows, valueKey, empty = "No tracked activity in this range." }) {
  const max = Math.max(1, ...rows.map((r) => Number(r[valueKey]) || 0));
  return (
    <section className="card p-5 sm:p-6">
      <h3 className="font-display text-lg font-bold">{title}</h3>
      {rows.length ? <ol className="mt-4 space-y-3">{rows.map((r, i) => <li key={`${r.path || r.label || r.source}-${i}`}>
        <div className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0 truncate font-semibold text-ink-700">{r.path || r.label || r.source}</span><b className="shrink-0 tabular-nums text-ink">{fmt(r[valueKey])}</b></div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-cream-200"><div className="h-full rounded-full bg-clay" style={{ width: `${Math.max(3, 100 * (Number(r[valueKey]) || 0) / max)}%` }} /></div>
      </li>)}</ol> : <p className="mt-4 text-sm text-ink-400">{empty}</p>}
    </section>
  );
}

function Trend({ rows }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.pageViews) || 0));
  const labels = useMemo(() => rows.length > 1 ? new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1]) : new Set([0]), [rows.length]);
  return (
    <section className="card overflow-hidden p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-display text-lg font-bold">Traffic over time</h3><p className="mt-1 text-xs text-ink-400">Page views per day until a visitor opts out.</p></div><span className="flex items-center gap-2 text-xs font-semibold text-ink-500"><i className="h-2.5 w-2.5 rounded-sm bg-clay" /> Views <i className="ml-2 h-2.5 w-2.5 rounded-sm bg-honey" /> Clicks</span></div>
      {rows.length ? <div className="mt-6 overflow-x-auto pb-1"><div className="flex h-44 min-w-[520px] items-end gap-1 border-b border-line px-1 sm:gap-1.5">{rows.map((r) => {
        const viewH = Math.max(2, 100 * Number(r.pageViews || 0) / max);
        const clickH = Math.max(2, 100 * Number(r.clicks || 0) / max);
        return <div key={r.day} className="group relative flex h-full min-w-[5px] flex-1 items-end justify-center gap-[2px]" title={`${r.day}: ${fmt(r.pageViews)} views, ${fmt(r.clicks)} clicks, ${fmt(r.visitors)} visitors`}>
          <span className="w-1/2 rounded-t-sm bg-clay/85 transition-colors group-hover:bg-clay" style={{ height: `${viewH}%` }} />
          <span className="w-1/2 rounded-t-sm bg-honey/90" style={{ height: `${clickH}%` }} />
        </div>;
      })}</div><div className="mt-2 flex justify-between px-1 text-[10px] text-ink-400">{[...labels].map((i) => <span key={rows[i]?.day}>{rows[i]?.day}</span>)}</div></div> : <p className="py-12 text-center text-sm text-ink-400">No consented traffic recorded yet.</p>}
    </section>
  );
}

export default function AdminAnalytics() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setData(null); setError("");
    authApi.admin.analytics(days).then((next) => { if (alive) setData(next); }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [days]);

  if (error) return <div role="alert" className="rounded-xl border border-magenta/30 bg-magenta-100 p-4 text-sm text-magenta">{error}</div>;
  if (!data) return <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>;
  const s = data.summary;
  const rate = s.visitors ? `${(100 * s.newUsers / s.visitors).toFixed(1)}%` : "0%";
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4"><div><h2 className="font-display text-2xl font-extrabold">Product analytics</h2><p className="mt-1 text-sm text-ink-500">First-party usage and account activity for RinDrow.</p></div><div className="flex rounded-full border border-line bg-paper p-1" role="group" aria-label="Report period">{RANGES.map((n) => <button key={n} onClick={() => setDays(n)} className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${days === n ? "bg-ink text-white" : "text-ink-500 hover:text-ink"}`}>{n === 365 ? "12 months" : `${n} days`}</button>)}</div></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Metric label="Page views" value={s.pageViews} note="First-party analytics" /><Metric label="Unique visitors" value={s.visitors} note="Browser IDs, until opt-out" /><Metric label="Button clicks" value={s.clicks} note="Tagged product actions" /><Metric label="Windows download clicks" value={s.downloadClicks} note="Click starts, not install confirmation" /></div>
      <Trend rows={data.daily} />
      <section className="card p-5 sm:p-6"><div><h3 className="font-display text-lg font-bold">Web vs desktop</h3><p className="mt-1 text-xs text-ink-400">Consent-based activity by app surface. Desktop counts appear when the hosted desktop client reports usage.</p></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{[["Web", data.surfaces?.web], ["Desktop", data.surfaces?.desktop]].map(([label, row]) => <article key={label} className="rounded-xl border border-line bg-paper p-4"><h4 className="font-bold">{label}</h4><div className="mt-3 grid grid-cols-2 gap-3 text-sm"><p><b className="block text-xl tabular-nums">{fmt(row?.pageViews)}</b><span className="text-ink-400">Page views</span></p><p><b className="block text-xl tabular-nums">{fmt(row?.visitors)}</b><span className="text-ink-400">Unique visitors</span></p><p><b className="block text-xl tabular-nums">{fmt(row?.clicks)}</b><span className="text-ink-400">Clicks</span></p><p><b className="block text-xl tabular-nums">{fmt(row?.downloadClicks)}</b><span className="text-ink-400">Download clicks</span></p></div></article>)}</div></section>
      <div className="grid gap-4 lg:grid-cols-2"><Metric label="New accounts" value={s.newUsers} note={`${rate} of consented visitors, approximate`} /><Metric label="Active accounts" value={s.activeAccounts} note="Signed-in users with a tracked event" /><Metric label="Projects started" value={s.projects} note={`${fmt(s.completedProjects)} completed`} /><Metric label="Publish jobs" value={s.publishJobs} note={`${fmt(s.published)} successful`} /></div>
      <div className="grid gap-4 lg:grid-cols-3"><RankedList title="Most visited pages" rows={data.topPages} valueKey="views" /><RankedList title="Clicked actions" rows={data.topClicks} valueKey="clicks" /><RankedList title="Visit sources" rows={data.sources} valueKey="views" /></div>
      <section className="card p-5 sm:p-6"><h3 className="font-display text-lg font-bold">Accounts by plan</h3><p className="mt-1 text-xs text-ink-400">All current accounts, not limited to the selected date range.</p><div className="mt-4 flex flex-wrap gap-3">{[["Free", "free"], ["Creator", "creator"], ["Pro", "pro"]].map(([label, key]) => <div key={key} className="rounded-xl border border-line bg-paper px-4 py-3"><p className="text-xs font-semibold text-ink-400">{label}</p><p className="mt-1 text-xl font-bold tabular-nums">{fmt(data.plans[key])}</p></div>)}</div></section>
      <p className="text-xs leading-relaxed text-ink-400">Page views, visitor counts and clicks are recorded by default until visitors choose Essential only. Account, project and publishing totals come from RinDrow’s operational database. Download clicks do not confirm that an installer was completed or opened.</p>
    </div>
  );
}
