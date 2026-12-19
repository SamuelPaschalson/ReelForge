import { useLane } from "../lane.js";
import { navigate } from "../router.js";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import PlatformIcon from "../components/PlatformIcon.jsx";
import { CheckIcon, ExternalIcon, InfoIcon, RefreshIcon, Spinner, TargetIcon } from "../components/Icons.jsx";

const ACCENT = "#6C47FF";      // the winner
const CONTEXT = "#D9D4EA";     // everything else (emphasis form)
const MIN_POSTS = 3;
const fmt = (n) => (n == null ? "–" : n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

function Tile({ label, value, hint }) {
  return (
    <div className="card p-5">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-400">{hint}</p>}
    </div>
  );
}

// One comparison: ranked bars of median views, the best well-supported row emphasised.
function Compare({ group, winner }) {
  const rows = group.rows.filter((r) => r.views != null);
  if (rows.length < 2) return null;
  const max = Math.max(1, ...rows.map((r) => r.views));
  return (
    <div className="card p-5">
      <p className="font-semibold text-ink">{group.label}</p>
      <p className="text-xs text-ink-400">Median views per post</p>
      <ul className="mt-3 space-y-2.5">
        {rows.map((r) => {
          const best = r.value === winner;
          const thin = r.n < MIN_POSTS;
          return (
            <li key={r.value} className="group" title={`${r.value}: median ${fmt(r.views)} views${r.watch != null ? `, ${r.watch}% watched` : ""} across ${r.n} post${r.n === 1 ? "" : "s"}`}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className={`truncate ${best ? "font-semibold text-ink" : "text-ink-600"}`}>{r.value}</span>
                <span className="shrink-0 tabular-nums text-ink-500">{fmt(r.views)} <span className="text-xs text-ink-400">· {r.n} post{r.n === 1 ? "" : "s"}</span></span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-cream-100">
                <div className="h-2 rounded-full transition-[width] group-hover:opacity-80"
                  style={{ width: `${Math.max(2, (r.views / max) * 100)}%`, background: best ? ACCENT : CONTEXT, opacity: thin && !best ? 0.6 : 1 }} />
              </div>
            </li>
          );
        })}
      </ul>
      {rows.every((r) => r.n < MIN_POSTS) && <p className="mt-3 text-xs text-ink-400">Needs {MIN_POSTS}+ posts in a group before RinDrow calls a winner.</p>}
    </div>
  );
}

export default function ResultsView() {
  const lane = useLane();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const tz = new Date().getTimezoneOffset();
  const load = () => api.results(tz).then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await api.refreshResults();
      setNote(r.updated ? `Updated ${r.updated} post${r.updated === 1 ? "" : "s"}.` : "Nothing new from YouTube yet.");
      if (r.errors?.length) setNote(`Some numbers couldn't be read: ${r.errors[0]}`);
      await load();
    } catch (e) { setNote(e.message); } finally { setBusy(false); }
  };

  const apply = async () => {
    const s = data.settings || {};
    const prev = (() => { try { return JSON.parse(localStorage.getItem("rf_defaults") || "{}"); } catch { return {}; } })();
    localStorage.setItem("rf_defaults", JSON.stringify({ ...prev, ...s }));
    let aps = 0;
    try {
      const list = await api.autopilots();
      for (const ap of list) {
        const patch = { settings: { ...(s.captionStyle ? { captionStyle: s.captionStyle } : {}), ...(s.coldOpen != null ? { coldOpen: s.coldOpen } : {}), ...(s.broll ? { broll: s.broll } : {}) } };
        if (s.postHour != null) { const d = new Date(); d.setHours(s.postHour, 0, 0, 0); patch.anchor = d.toISOString(); }
        await api.updateAutopilot(ap.id, patch);
        aps += 1;
      }
    } catch { /* autopilot not available: New project defaults still saved */ }
    setNote(`Saved as your starting settings for new projects${aps ? ` and ${aps} autopilot${aps === 1 ? "" : "s"}` : ""}.`);
  };

  const withViews = useMemo(() => (data?.posts || []).filter((p) => p.views != null), [data]);

  if (error) return <div className="wrap py-10 text-sm text-clay-600">{error}</div>;
  if (!data) return <div className="grid place-items-center py-40 text-clay"><Spinner width="28" height="28" /></div>;

  const settingsCount = Object.keys(data.settings || {}).length;
  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Results</h1>
          <p className="mt-1 text-sm text-ink-500">
            How your posts did, and what the ones that did well have in common.
            {data.lastRefresh ? ` Numbers from ${ago(data.lastRefresh)}.` : ""}
          </p>
        </div>
        <button onClick={refresh} disabled={busy || !data.youtubeConnected} className="btn-ghost px-4 py-2 text-sm">
          <RefreshIcon width="14" height="14" className={busy ? "animate-spin" : ""} /> Refresh numbers
        </button>
      </div>
      {note && <p className="mb-4 rounded-xl bg-cream-50 px-3.5 py-2.5 text-sm text-ink-600">{note}</p>}

      {!data.youtubeConnected ? (
        <div className="card p-10 text-center">
          <TargetIcon width="26" height="26" className="mx-auto text-clay" />
          <h2 className="mt-4 text-xl font-bold">Connect YouTube to see results</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-500">RinDrow reads views and watch time for the posts it made, then shows what works on your channel. TikTok and Instagram come next.</p>
          <a href="#/accounts" className="btn-primary mt-6 px-6 py-3 text-sm">Connect a channel</a>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Tile label="Posts with numbers" value={withViews.length} hint={`of ${data.posts.length} posted through RinDrow`} />
            <Tile label="Median views" value={fmt(data.medianViews)} hint="Half your posts get more than this" />
            <Tile label="Median watched" value={data.medianWatch != null ? `${data.medianWatch}%` : "–"}
              hint={data.watchTime ? "Of each video, on average" : "Reconnect YouTube in Channels to allow watch time"} />
          </div>

          <div className="card mt-6 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold">What's working</h2>
                <p className="text-xs text-ink-400">Only differences of 30% or more, backed by at least {MIN_POSTS} posts on each side.</p>
              </div>
              {settingsCount > 0 && (
                <button onClick={apply} className="btn-primary px-4 py-2 text-sm"><CheckIcon width="14" height="14" /> Use what works</button>
              )}
            </div>
            {data.findings.length ? (
              <ul className="mt-4 space-y-2">
                {data.findings.map((f) => (
                  <li key={f.key} className="flex items-start gap-2 rounded-xl bg-clay-100/60 px-3.5 py-2.5 text-sm text-ink-700">
                    <TargetIcon width="15" height="15" className="mt-0.5 shrink-0 text-clay" /> {f.text}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-xl bg-cream-50 px-3.5 py-3 text-sm text-ink-500">
                {withViews.length < 6 ? "Not enough posts with numbers yet. Keep posting; after a dozen or so, patterns start to show." : "No clear winner yet: your posts do about the same whichever way they're made. Try varying one thing at a time."}
              </p>
            )}
            {lane && !lane.lane && (
              <p className="mt-3 text-xs text-ink-500">
                <button type="button" onClick={() => navigate("/trends")} className="font-bold text-clay-600 hover:underline">Save your niche</button> to see how posts in it do against the rest.
              </p>
            )}
            {settingsCount > 0 && <p className="mt-3 text-xs text-ink-400">"Use what works" sets these as the starting settings in New project and on your autopilots. You can still change anything.</p>}
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.groups.map((g) => <Compare key={g.key} group={g} winner={data.recommend[g.key]} />)}
          </div>

          <div className="card mt-6 overflow-hidden p-0">
            <div className="px-5 pt-5"><h2 className="font-display text-lg font-bold">Your posts</h2><p className="text-xs text-ink-400">Most viewed first</p></div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wider text-ink-400">
                  <tr><th className="px-5 py-2 font-bold">Post</th><th className="px-3 py-2 text-right font-bold">Views</th><th className="px-3 py-2 text-right font-bold">Watched</th><th className="px-3 py-2 text-right font-bold">Likes</th><th className="px-5 py-2" /></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.posts.slice(0, 50).map((p) => (
                    <tr key={p.id} className="hover:bg-cream-50">
                      <td className="max-w-[22rem] px-5 py-2.5">
                        <div className="flex items-center gap-2"><PlatformIcon platform={p.platform} size={18} /><span className="truncate" title={p.title}>{p.title}</span></div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmt(p.views)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{p.avgViewPct != null ? `${p.avgViewPct}%` : "–"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmt(p.likes)}</td>
                      <td className="px-5 py-2.5 text-right">{p.url && <a href={p.url} target="_blank" rel="noreferrer" className="text-ink-400 hover:text-clay"><ExternalIcon width="14" height="14" /></a>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="mt-6 flex items-start gap-2 text-xs text-ink-400">
            <InfoIcon width="14" height="14" className="mt-px shrink-0" />
            YouTube numbers for posts RinDrow made in the last 90 days, refreshed every few hours. Watch time needs the channel's permission (reconnect it in Channels once) and runs a day or two behind.
          </p>
        </>
      )}
    </div>
  );
}
