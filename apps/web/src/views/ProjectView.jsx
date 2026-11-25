import { useEffect, useRef, useState } from "react";
import { getProject } from "../api.js";
import StageTimeline from "../components/StageTimeline.jsx";
import ClipCard from "../components/ClipCard.jsx";
import ClipModal from "../components/ClipModal.jsx";
import { PlusIcon, Spinner, FilmIcon, ArrowLeft } from "../components/Icons.jsx";
import StatusPill from "../components/StatusPill.jsx";

function Shell({ children, onNew, onBack, title, status }) {
  return (
    <div className="wrap max-w-5xl pb-24 pt-8">
      <button
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-ink-500 transition hover:text-clay"
      >
        <ArrowLeft width="18" height="18" /> Back to projects
      </button>
      <div className="mb-8 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-sm text-ink-500">{title}</p>
          {status && <div className="mt-1.5"><StatusPill status={status} /></div>}
        </div>
        <button onClick={onNew} className="btn-ghost shrink-0">
          <PlusIcon width="16" height="16" /> New project
        </button>
      </div>
      {children}
    </div>
  );
}

export default function ProjectView({ projectId, onNew, onBack, onSignIn }) {
  const [project, setProject] = useState(null);
  const [clip, setClip] = useState(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    let alive = true;
    async function poll() {
      try {
        const p = await getProject(projectId);
        if (!alive) return;
        setProject(p);
        if (p.status === "done" || p.status === "error") return;
      } catch {
        if (alive) setFailed(true);
        return;
      }
      timer.current = setTimeout(poll, 1500);
    }
    poll();
    return () => { alive = false; clearTimeout(timer.current); };
  }, [projectId]);

  if (failed) {
    return <Shell onNew={onNew} onBack={onBack} title="Project"><div className="card p-8 text-center text-ink-500">Could not load this project.</div></Shell>;
  }
  if (!project) {
    return <Shell onNew={onNew} onBack={onBack} title="Loading"><div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div></Shell>;
  }

  const working = project.status === "queued" || project.status === "running";

  return (
    <Shell onNew={onNew} onBack={onBack} title={project.source?.name} status={project.status}>
      {working && (
        <div className="card animate-fade-up p-7 sm:p-10">
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-semibold">Forging your clips…</h2>
            <p className="mt-2 text-sm text-ink-500">
              This runs locally on CPU — a long video takes a few minutes. You can keep this tab open.
            </p>
          </div>
          <StageTimeline stages={project.stages} message={project.message} />
        </div>
      )}

      {project.status === "error" && (
        <div className="card p-7">
          <h2 className="text-xl font-semibold text-clay-600">Something went wrong</h2>
          <pre className="mt-3 overflow-auto rounded-xl border border-line bg-cream-50 p-4 text-xs text-ink-500">{project.error}</pre>
          <button onClick={onNew} className="btn-ghost mt-5">Start over</button>
        </div>
      )}

      {project.status === "done" && project.clips.length === 0 && (
        <div className="card flex flex-col items-center p-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-cream-100 text-ink-400">
            <FilmIcon width="26" height="26" />
          </span>
          <h2 className="mt-5 text-xl font-semibold">No clips found</h2>
          <p className="mt-2 max-w-sm text-sm text-ink-500">
            We couldn't find any clippable speech in this video. ReelForge works from spoken
            content — try a video with clear narration or dialogue.
          </p>
          <button onClick={onNew} className="btn-primary mt-6"><PlusIcon width="18" height="18" /> New project</button>
        </div>
      )}

      {project.status === "done" && project.clips.length > 0 && (
        <div className="animate-fade-up">
          <div className="mb-5 flex items-end justify-between">
            <h2 className="text-xl font-semibold">
              {project.clips.length} {project.clips.length === 1 ? "clip" : "clips"} ready
            </h2>
            <div className="flex items-center gap-4 text-sm">
              {project.transcriptUrl && (
                <a href={project.transcriptUrl} className="font-medium text-clay-600 hover:underline">Download transcript</a>
              )}
              <span className="text-ink-400">Ranked by virality</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {project.clips.map((c, i) => <ClipCard key={c.id} clip={c} index={i} onOpen={setClip} />)}
          </div>
        </div>
      )}

      <ClipModal clip={clip} projectId={projectId} onClose={() => setClip(null)} onSignIn={onSignIn} />
    </Shell>
  );
}
