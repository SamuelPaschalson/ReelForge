import { useEffect, useRef, useState } from "react";
import { listProjects, deleteProject } from "../api.js";
import StatusPill from "../components/StatusPill.jsx";
import { PlusIcon, FilmIcon, TrashIcon, ArrowRight, Spinner } from "../components/Icons.jsx";

function timeAgo(ms) {
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function Stat({ label, value, accent }) {
  return (
    <div className="rounded-xl2 border border-line bg-paper p-5 shadow-soft">
      <p className="text-sm text-ink-500">{label}</p>
      <p className={`mt-1 font-display text-3xl font-semibold ${accent || "text-ink"}`}>{value}</p>
    </div>
  );
}

function Cover({ cover, name }) {
  return (
    <div className="relative aspect-square w-20 shrink-0 overflow-hidden rounded-xl border border-line bg-cream-100 sm:w-24">
      {cover ? (
        <img src={cover} alt={name} className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full w-full place-items-center bg-gradient-to-br from-cream-100 to-cream-200 text-ink-400">
          <FilmIcon width="22" height="22" />
        </div>
      )}
    </div>
  );
}

function ProjectRow({ p, onOpen, onDelete, deleting }) {
  return (
    <div className="group flex items-center gap-4 rounded-xl2 border border-line bg-paper p-3 pr-4 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift">
      <button onClick={() => onOpen(p.id)} className="flex min-w-0 flex-1 items-center gap-4 text-left">
        <Cover cover={p.cover} name={p.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-ink">{p.name || "Untitled video"}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
            <StatusPill status={p.status} />
            <span>{p.nClips} {p.nClips === 1 ? "clip" : "clips"}</span>
            <span className="text-ink-400">· {timeAgo(p.createdAt)}</span>
          </div>
        </div>
      </button>
      <button
        onClick={() => onDelete(p)}
        disabled={deleting}
        title="Delete project"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-400 transition hover:bg-clay-100 hover:text-clay-600 disabled:opacity-50"
      >
        {deleting ? <Spinner width="16" height="16" /> : <TrashIcon width="18" height="18" />}
      </button>
    </div>
  );
}

export default function DashboardView({ onOpen, onNew }) {
  const [projects, setProjects] = useState(null);
  const [failed, setFailed] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const timer = useRef(null);

  async function handleDelete(p) {
    if (!window.confirm(`Delete "${p.name || "this project"}" and its clips? This can't be undone.`)) return;
    setDeletingId(p.id);
    try {
      await deleteProject(p.id);
      setProjects((ps) => (ps || []).filter((x) => x.id !== p.id));
    } catch (e) {
      window.alert(e.message);
    } finally {
      setDeletingId(null);
    }
  }

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const data = await listProjects();
        if (!alive) return;
        setProjects(data);
        // Keep refreshing while anything is still processing.
        const busy = data.some((p) => p.status === "running" || p.status === "queued");
        timer.current = setTimeout(load, busy ? 2500 : 8000);
      } catch {
        if (alive) setFailed(true);
      }
    }
    load();
    return () => { alive = false; clearTimeout(timer.current); };
  }, []);

  const stats = {
    total: projects?.length || 0,
    clips: projects?.reduce((a, p) => a + (p.nClips || 0), 0) || 0,
    ready: projects?.filter((p) => p.status === "done").length || 0,
  };

  return (
    <div className="wrap max-w-4xl pb-24 pt-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Your projects</h1>
          <p className="mt-1 text-ink-500">Every video you've clipped, and how each one turned out.</p>
        </div>
        <button onClick={onNew} className="btn-primary">
          <PlusIcon width="18" height="18" /> New project
        </button>
      </div>

      <div className="mb-8 grid grid-cols-3 gap-4">
        <Stat label="Projects" value={stats.total} />
        <Stat label="Clips generated" value={stats.clips} accent="text-clay" />
        <Stat label="Ready" value={stats.ready} accent="text-pine" />
      </div>

      {failed && <div className="card p-8 text-center text-ink-500">Could not load your projects.</div>}

      {!failed && projects === null && (
        <div className="grid place-items-center py-20 text-clay"><Spinner width="26" height="26" /></div>
      )}

      {!failed && projects?.length === 0 && (
        <div className="card flex flex-col items-center p-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-cream-100 text-ink-400">
            <FilmIcon width="26" height="26" />
          </span>
          <h2 className="mt-5 text-xl font-semibold">No projects yet</h2>
          <p className="mt-2 max-w-sm text-sm text-ink-500">
            Upload your first video and ReelForge will turn it into a set of short, captioned clips.
          </p>
          <button onClick={onNew} className="btn-primary mt-6">
            Upload a video <ArrowRight width="18" height="18" />
          </button>
        </div>
      )}

      {!failed && projects?.length > 0 && (
        <div className="grid gap-3">
          {projects.map((p) => (
            <ProjectRow key={p.id} p={p} onOpen={onOpen} onDelete={handleDelete} deleting={deletingId === p.id} />
          ))}
        </div>
      )}
    </div>
  );
}
