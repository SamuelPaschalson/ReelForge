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
  const shown = (projects || []).filter((p) =>
    filter === "all" ? true : filter === "active" ? ["queued", "running"].includes(p.status) : p.status === filter,
  );

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Projects</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-ink-500">
            <span className={`h-2 w-2 rounded-full ${live ? "bg-pine" : "bg-ink-400"}`} />
            {live ? "Live" : "Connecting…"} · {projects?.length ?? 0} total
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {["all", "active", "done", "error"].map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={`chip ${filter === f ? "chip-on" : "chip-off"} capitalize`}>{f}</button>
          ))}
          <a href="#/" className="btn-primary px-5 py-2.5 text-sm"><PlusIcon width="16" height="16" /> New</a>
        </div>
      </div>
      {error && <div className="card p-6 text-sm text-clay-600">{error}</div>}
      {!projects && !error && <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>}
      {projects && !shown.length && (
        <div className="card flex flex-col items-center p-12 text-center">
          <FilmIcon width="28" height="28" className="text-ink-400" />
          <p className="mt-3 text-ink-500">Nothing here yet.</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {shown.map((p, i) => <ProjectTile key={p.id} p={p} index={i} />)}
      </div>
    </div>
  );
}
