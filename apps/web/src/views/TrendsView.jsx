import { useEffect, useState } from "react";
import { api } from "../api.js";
import { setLaneCache } from "../lane.js";
import { navigate } from "../router.js";
import { ArrowRight, CheckIcon, ExternalIcon, InfoIcon, RefreshIcon, Spinner, TrendIcon } from "../components/Icons.jsx";

// Trends: what's getting views this week, in the user's niche (lane) or across YouTube.
// "Make my take" turns a trend into a story video with the user's own angle on it.
const REGIONS = [
  ["", "United States"], ["GB", "United Kingdom"], ["CA", "Canada"], ["AU", "Australia"], ["IN", "India"],
  ["NG", "Nigeria"], ["ZA", "South Africa"], ["KE", "Kenya"], ["GH", "Ghana"], ["PH", "Philippines"],
  ["DE", "Germany"], ["FR", "France"], ["ES", "Spain"], ["BR", "Brazil"], ["MX", "Mexico"],
];

// Each angle: label, hint, story style, and how the topic starts.
const ANGLES = [
  ["missed", "What people missed", "The details most viewers didn't notice.", "facts", "The details most people missed about"],
  ["explained", "Explained", "Why it happened and what it means, simply.", "explainer", "Explain clearly, for someone who hasn't seen it, what is going on with"],
  ["theory", "My theory", "A theory about what comes next, clearly labelled as one.", "story", "Build a theory, clearly labelled as a theory, about what comes next after"],
  ["ranked", "Ranked", "A countdown of the best or most surprising parts.", "facts", "A countdown ranking of the most surprising parts of"],
  ["honest", "Honest take", "A fair, direct opinion: what's good, what's not.", "explainer", "Give an honest, fair opinion on what is good and what is not about"],
];

const fmt = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n)).replace(".0", "");
function ago(t) {
  const h = Math.max(1, Math.round((Date.now() - t) / 3600_000));
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

function takeTopic(angle, trend, lane) {
  const where = lane ? `in ${lane}` : "on YouTube";
  const about = trend.about ? ` What is known: ${trend.about.slice(0, 170)}.` : "";
  const text = `${angle[4]} "${trend.title}" (trending ${where} this week, from ${trend.channel}).${about} Stick to what is known and label guesses as theories. Use your own words; don't retell the original video line by line.`;
  return text.slice(0, 500);
}

function makeTake(angle, trend, lane) {
  sessionStorage.setItem("rf_take_preset", JSON.stringify({
    storyTopic: takeTopic(angle, trend, lane),
    storyStyle: angle[3],
    storyMinutes: trend.short ? 1 : 3,
    takeOf: trend.title.slice(0, 80),
  }));
  navigate("/new?tool=take");
}

function LaneCard({ lane, onSaved }) {
  const [form, setForm] = useState(lane);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => setForm(lane), [lane]);
  const dirty = form.lane !== lane.lane || form.keywords !== lane.keywords || form.region !== lane.region;
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const saved = await api.saveLane(form);
      setLaneCache(saved);
      onSaved(saved);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="card p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-clay-100 text-clay-600"><TrendIcon width="18" height="18" /></span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-ink">Your niche</h2>
          <p className="text-sm text-ink-500">Channels that grow stick to one kind of video. Trends and the titles "Write with AI" suggests follow it.</p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_200px]">
        <label className="block">
          <span className="label">Niche</span>
          <input className="input" maxLength={60} placeholder="e.g. movie recaps, chess, true crime" value={form.lane} onChange={(e) => setForm({ ...form, lane: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">Also search for (optional)</span>
          <input className="input" maxLength={120} placeholder="e.g. thriller, ending explained" value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">Country</span>
          <select className="input" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })}>
            {REGIONS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy || !dirty} className="btn-primary px-4 py-2 text-sm disabled:opacity-50">
          {busy ? <Spinner width="15" height="15" /> : done ? <CheckIcon width="15" height="15" /> : null} {done ? "Saved" : "Save niche"}
        </button>
        {err && <span className="text-xs font-semibold text-magenta">{err}</span>}
      </div>
    </form>
  );
}

function TrendRow({ t, lane, rank }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="card overflow-hidden p-0">
      <div className="flex flex-col gap-4 p-4 sm:flex-row">
        <a href={t.url} target="_blank" rel="noopener noreferrer" className="relative block w-full shrink-0 overflow-hidden rounded-xl bg-cream-200 sm:w-56">
          {t.thumb ? <img src={t.thumb} alt="" loading="lazy" className="aspect-video w-full object-cover" /> : <div className="aspect-video" />}
          <span className="absolute left-2 top-2 rounded-full bg-ink/80 px-2 py-0.5 text-xs font-bold text-white">#{rank}</span>
          <span className="absolute bottom-2 right-2 rounded-full bg-ink/80 px-2 py-0.5 text-xs font-bold text-white">{t.short ? "Short" : `${Math.round(t.seconds / 60)} min`}</span>
        </a>
        <div className="min-w-0 flex-1">
          <a href={t.url} target="_blank" rel="noopener noreferrer" className="group inline-flex items-start gap-1.5 font-semibold text-ink hover:text-clay-600">
            <span className="line-clamp-2">{t.title}</span>
            <ExternalIcon width="13" height="13" className="mt-1 shrink-0 opacity-50 group-hover:opacity-100" />
          </a>
          <p className="mt-1 text-sm text-ink-500">{t.channel}</p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-600">
            <span><b className="text-ink">{fmt(t.views)}</b> views</span>
            <span><b className="text-ink">{fmt(t.perHour)}</b> an hour</span>
            <span>{ago(t.publishedAt)}</span>
          </p>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
            className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-full bg-clay px-4 py-2 text-sm font-bold text-white hover:bg-clay-600">
            Make my take <ArrowRight width="15" height="15" className={`transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
        </div>
      </div>
      {open && (
        <div className="bg-cream-100 px-4 py-3">
          <p className="text-xs font-bold text-ink">Pick your angle. It opens as a story video you can edit before it's made.</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {ANGLES.map((a) => (
              <button key={a[0]} type="button" onClick={() => makeTake(a, t, lane)}
                className="cursor-pointer rounded-xl bg-white px-3 py-2 text-left ring-1 ring-line transition-colors hover:ring-clay/50">
                <span className="block text-sm font-semibold text-ink">{a[1]}</span>
                <span className="block text-xs text-ink-500">{a[2]}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}

export default function TrendsView() {
  const [lane, setLane] = useState(null);
  const [all, setAll] = useState(false);
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => { api.lane().then(setLane).catch(() => setLane({ lane: "", keywords: "", region: "" })); }, []);
  const useAll = all || !lane?.lane;
  function load() {
    if (!lane) return;
    setLoading(true);
    setErr(null);
    api.trends(useAll).then(setData).catch((e) => { setErr(e.message); setData(null); }).finally(() => setLoading(false));
  }
  useEffect(load, [lane, useAll]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 max-w-2xl">
        <h1 className="page-title">Trends</h1>
        <p className="mt-2 text-ink-500">What's getting views this week, ranked by views an hour. Pick one and make your own take on it.</p>
      </div>
      <div className="grid max-w-[1180px] gap-5">
        {lane && <LaneCard lane={lane} onSaved={setLane} />}
        <div className="flex flex-wrap items-center gap-3">
          {lane?.lane ? (
            <div role="radiogroup" aria-label="Which trends" className="flex rounded-full bg-white p-0.5 ring-1 ring-line">
              {[[false, `In ${lane.lane}`], [true, "Everything"]].map(([v, label]) => (
                <button key={label} type="button" role="radio" aria-checked={all === v} onClick={() => setAll(v)}
                  className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-bold transition-colors ${all === v ? "bg-ink text-white" : "text-ink-500 hover:text-ink"}`}>{label}</button>
              ))}
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-ink-500"><InfoIcon width="15" height="15" className="text-clay" /> Showing the most popular videos. Save your niche above to see trends in it.</p>
          )}
          {data?.at && <span className="text-xs text-ink-400">Updated {ago(data.at).replace(" ago", "")} ago</span>}
          <button type="button" onClick={load} disabled={loading} className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-ink-500 hover:text-ink disabled:opacity-50">
            <RefreshIcon width="15" height="15" /> Refresh
          </button>
        </div>
        {err && <p className="rounded-xl bg-magenta/10 px-4 py-3 text-sm font-medium text-magenta">{err}</p>}
        {loading && !data && <div className="flex items-center gap-2 text-sm text-ink-500"><Spinner width="16" height="16" /> Finding what's trending…</div>}
        {data && !data.items.length && <p className="text-sm text-ink-500">Nothing new this week for that niche. Try broader words, or switch to Everything.</p>}
        {data?.items?.length > 0 && (
          <ol className={`grid gap-3 transition-opacity ${loading ? "opacity-60" : ""}`}>
            {data.items.map((t, i) => <TrendRow key={t.id} t={t} rank={i + 1} lane={useAll ? "" : lane?.lane} />)}
          </ol>
        )}
      </div>
    </div>
  );
}
