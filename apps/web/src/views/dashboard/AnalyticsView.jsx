import { useEffect, useState } from "react";
import { listProjects, listPublishing } from "../../api.js";
import { Spinner, WaveIcon } from "../../components/Icons.jsx";

function Stat({ label, value, accent }) {
  return (
    <div className="rounded-xl2 border border-line bg-paper p-5 shadow-soft">
      <p className="text-sm text-ink-500">{label}</p>
      <p className={`mt-1 font-display text-3xl font-semibold ${accent || "text-ink"}`}>{value}</p>
    </div>
  );
}

export default function AnalyticsView() {
  const [data, setData] = useState(null);

  useEffect(() => {
    Promise.all([listProjects(), listPublishing()])
      .then(([projects, publishing]) => setData({ projects, publishing }))
      .catch(() => setData({ projects: [], publishing: [] }));
  }, []);

  if (!data) return <div className="grid place-items-center py-24 text-clay"><Spinner width="26" height="26" /></div>;

  const clips = data.projects.reduce((a, p) => a + (p.nClips || 0), 0);
  const published = data.publishing.filter((j) => j.status === "done").length;

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Projects" value={data.projects.length} />
        <Stat label="Clips generated" value={clips} accent="text-clay" />
        <Stat label="Published" value={published} accent="text-pine" />
        <Stat label="Scheduled" value={data.publishing.filter((j) => j.status === "scheduled").length} />
      </div>

      <div className="mt-8 rounded-xl2 border border-dashed border-line bg-paper/50 p-10 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-cream-100 text-ink-400"><WaveIcon width="22" height="22" /></span>
        <h3 className="mt-4 text-lg font-semibold">Per-post performance is coming</h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-ink-500">
          Once your clips are published, views, retention and engagement will sync here from each
          connected platform.
        </p>
      </div>
    </div>
  );
}
