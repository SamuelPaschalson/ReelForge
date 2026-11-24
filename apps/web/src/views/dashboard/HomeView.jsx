import { useEffect, useState } from "react";
import { useAuth } from "../../auth/AuthContext.jsx";
import { listProjects } from "../../api.js";
import Uploader from "../../components/Uploader.jsx";
import StatusPill from "../../components/StatusPill.jsx";
import { FilmIcon, ArrowRight } from "../../components/Icons.jsx";

function timeAgo(ms) {
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function ProjectCard({ p, onOpen }) {
  return (
    <button onClick={() => onOpen(p.id)} className="group overflow-hidden rounded-xl2 border border-line bg-paper text-left shadow-soft transition hover:-translate-y-1 hover:shadow-lift">
      <div className="relative aspect-video overflow-hidden bg-cream-100">
        {p.cover ? (
          <img src={p.cover} alt={p.name} className="h-full w-full object-cover" />
        ) : (
          <div className="grid h-full w-full place-items-center text-ink-400"><FilmIcon width="26" height="26" /></div>
        )}
        <span className="absolute left-2 top-2"><StatusPill status={p.status} /></span>
      </div>
      <div className="p-3">
        <p className="truncate text-sm font-medium text-ink">{p.name || "Untitled"}</p>
        <p className="mt-1 text-xs text-ink-400">{p.nClips} clips · {timeAgo(p.createdAt)}</p>
      </div>
    </button>
  );
}

export default function HomeView({ onOpen, onSeeAll, plan, onUpgrade, onCreate, submitting, error }) {
  const { user } = useAuth();
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    let alive = true;
    const load = () => listProjects().then((d) => alive && setRecent(d.slice(0, 4))).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
      {/* Hero */}
      <div className="overflow-hidden rounded-xl3 border border-line bg-gradient-to-br from-paper to-cream-50 p-6 shadow-soft sm:p-10">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">
            Hey{user?.name ? `, ${user.name.split(" ")[0]}` : ""} — turn a long video into <span className="text-clay">viral clips</span>
          </h2>
          <p className="mt-2 text-sm text-ink-500">Drop a video or paste a link. Options appear once it's added.</p>
        </div>
        <div className="mx-auto mt-6 max-w-2xl">
          <Uploader onCreate={onCreate} submitting={submitting} error={error} plan={plan} onUpgrade={onUpgrade} />
        </div>
      </div>

      {/* Recent */}
      <div className="mt-10 flex items-center justify-between">
        <h3 className="text-lg font-semibold">Recent projects</h3>
        <button onClick={onSeeAll} className="inline-flex items-center gap-1 text-sm font-medium text-clay-600 hover:underline">
          See all <ArrowRight width="15" height="15" />
        </button>
      </div>
      {recent.length === 0 ? (
        <div className="mt-4 rounded-xl2 border border-dashed border-line bg-paper/50 p-10 text-center text-sm text-ink-400">
          Your projects will appear here once you create one.
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {recent.map((p) => <ProjectCard key={p.id} p={p} onOpen={onOpen} />)}
        </div>
      )}
    </div>
  );
}
