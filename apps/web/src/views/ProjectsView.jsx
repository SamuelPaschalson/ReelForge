import { useEffect, useState } from "react";
import { api, useLiveEvents } from "../api.js";
import ProjectTile from "../components/ProjectTile.jsx";
import { PlusIcon, Spinner, FilmIcon } from "../components/Icons.jsx";

// Project list kept live by the global SSE feed (statuses + progress update in place).
export function useProjectList() {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(null);
  const load = () => api.projects().then((p) => { setProjects(p); setError(null); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const live = useLiveEvents({
    project: (p) =>
      setProjects((list) => {
        if (!list) return list;
        const i = list.findIndex((x) => x.id === p.id);
        if (i === -1) return [p, ...list];
        const next = list.slice();
        next[i] = { ...next[i], ...p };
        return next;
      }),
    removed: ({ id }) => setProjects((list) => list?.filter((x) => x.id !== id)),
  }, { onOpen: load });
  return { projects, error, live };
}

export default function ProjectsView() {
  const { projects, error, live } = useProjectList();
  const [filter, setFilter] = useState("all");
  const [hidden, setHidden] = useState(() => new Set());
  const all = (projects || []).filter((p) => !hidden.has(p.id));
  const isActive = (p) => ["queued", "running"].includes(p.status);
  const counts = {
    all: all.length,
    active: all.filter(isActive).length,
    done: all.filter((p) => p.status === "done").length,
    error: all.filter((p) => p.status === "error" || p.status === "canceled").length,
  };
  const shown = all.filter((p) =>
    filter === "all" ? true : filter === "active" ? isActive(p) : filter === "error" ? ["error", "canceled"].includes(p.status) : p.status === filter,
  );
  const madeCount = all.reduce((n, p) => n + (p.nClips || 0), 0);
  const FILTERS = [["all", "All"], ["active", "Processing"], ["done", "Ready"], ["error", "Needs attention"]];

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Projects</h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-500">
            <span className="inline-flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                {live && <span className="absolute inline-flex h-full w-full animate-ping-soft rounded-full bg-pine" />}
                <span className={`relative inline-flex h-2 w-2 rounded-full ${live ? "bg-pine" : "bg-ink-400"}`} />
              </span>
              {live ? "Live updates" : "Connecting…"}
            </span>
            <span>{counts.all} project{counts.all === 1 ? "" : "s"}</span>
            {madeCount > 0 && <span>{madeCount} video{madeCount === 1 ? "" : "s"} made</span>}
            {counts.active > 0 && <span className="font-semibold text-clay-600">{counts.active} processing now</span>}
          </p>
        </div>
        <a href="#/" className="btn-primary px-5 py-2.5 text-sm"><PlusIcon width="16" height="16" /> New project</a>
      </div>
      {all.length > 0 && (
        <div role="tablist" aria-label="Filter projects" className="mb-6 inline-flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-white p-1 shadow-soft">
          {FILTERS.map(([f, label]) => (
            <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition ${filter === f ? "bg-ink text-white shadow" : "text-ink-500 hover:bg-cream-100 hover:text-ink"}`}>
              {label}
              <span className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${filter === f ? "bg-white/20" : "bg-cream-100 text-ink-500"}`}>{counts[f]}</span>
            </button>
          ))}
        </div>
      )}
      {error && <div className="card p-6 text-sm text-clay-600">{error}</div>}
      {!projects && !error && <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>}
      {projects && !shown.length && (all.length === 0 ? (
        <div className="card overflow-hidden">
          <div className="grid items-center gap-8 p-8 sm:p-12 lg:grid-cols-[1.2fr_1fr]">
            <div>
              <p className="kicker">Welcome to ReelForge</p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">Turn your first long video into clips</h2>
              <ol className="mt-6 space-y-4">
                {[
                  ["Upload a video or paste a link", "Podcasts, talks, webinars, sermons: anything with speech."],
                  ["Get ranked, captioned vertical clips", "Faces tracked, captions animated, every clip quality-checked."],
                  ["Connect a channel and publish", "YouTube, TikTok, Instagram and Facebook in one click."],
                ].map(([t, d], i) => (
                  <li key={t} className="flex gap-4">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-clay-100 font-display text-sm font-bold text-clay-600">{i + 1}</span>
                    <div><p className="font-semibold">{t}</p><p className="text-sm text-ink-500">{d}</p></div>
                  </li>
                ))}
              </ol>
              <div className="mt-8 flex flex-wrap gap-3">
                <a href="#/" onClick={(e) => { e.preventDefault(); window.location.hash = "#/"; setTimeout(() => document.getElementById("start")?.scrollIntoView({ behavior: "smooth" }), 80); }} className="btn-primary px-6 py-3 text-sm"><PlusIcon width="16" height="16" /> Create your first project</a>
                <a href="#/accounts" className="btn-ghost px-5 py-3">Connect a channel</a>
              </div>
            </div>
            <div className="hidden justify-center gap-3 lg:flex" aria-hidden="true">
              {["from-[#2B1A6E] to-[#120A35]", "from-[#3A1450] to-[#170824]", "from-[#1E2266] to-[#0C0E2E]"].map((bg, i) => (
                <div key={bg} className={`aspect-[9/16] w-28 rounded-2xl bg-gradient-to-b ${bg} shadow-lift ring-1 ring-black/5 ${i === 1 ? "-translate-y-5" : ""}`}>
                  <div className="mx-auto mt-[62%] h-1.5 w-3/5 rounded-full bg-white/70" />
                  <div className="mx-auto mt-1.5 h-1.5 w-2/5 rounded-full bg-honey" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="card flex flex-col items-center p-12 text-center">
          <FilmIcon width="28" height="28" className="text-ink-400" />
          <p className="mt-3 text-ink-500">Nothing here right now.</p>
        </div>
      ))}
      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
        {shown.map((p, i) => <ProjectTile key={p.id} p={p} index={i} onDeleted={(id) => setHidden((h) => new Set(h).add(id))} />)}
      </div>
    </div>
  );
}
