import { useEffect, useState } from "react";
import { listPublishing } from "../../api.js";
import { Spinner, SendIcon, ArrowRight } from "../../components/Icons.jsx";

const STATUS_CLS = {
  scheduled: "text-ink-500 bg-cream-100 border-line",
  queued: "text-clay-600 bg-clay-100 border-clay/30",
  publishing: "text-clay-600 bg-clay-100 border-clay/30",
  done: "text-pine bg-pine-100 border-pine/25",
  failed: "text-clay-600 bg-clay-100 border-clay/30",
};

function fmt(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleString();
}

export default function PublishedView() {
  const [jobs, setJobs] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = () => listPublishing().then((d) => alive && setJobs(d)).catch(() => alive && setJobs([]));
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8">
      <p className="mb-6 text-sm text-ink-500">Everything you've published or scheduled across your connected platforms.</p>

      {jobs === null ? (
        <div className="grid place-items-center py-20 text-clay"><Spinner width="26" height="26" /></div>
      ) : jobs.length === 0 ? (
        <div className="card flex flex-col items-center p-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-cream-100 text-ink-400"><SendIcon width="24" height="24" /></span>
          <h2 className="mt-5 text-xl font-semibold">Nothing published yet</h2>
          <p className="mt-2 max-w-sm text-sm text-ink-500">Open a clip and hit Publish to post it — or schedule it for later.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl2 border border-line bg-paper shadow-soft">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wider text-ink-400">
              <tr>
                <th className="px-5 py-3 font-semibold">Clip</th>
                <th className="px-5 py-3 font-semibold">Platform</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">When</th>
                <th className="px-5 py-3 font-semibold">Link</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className="border-b border-line/70 last:border-0">
                  <td className="px-5 py-3"><p className="max-w-[220px] truncate font-medium text-ink">{j.title || j.clipKey}</p></td>
                  <td className="px-5 py-3 capitalize text-ink-600">{j.platform}</td>
                  <td className="px-5 py-3">
                    <span className={`rounded-full border px-2.5 py-1 text-xs font-medium capitalize ${STATUS_CLS[j.status] || STATUS_CLS.queued}`}>{j.status}</span>
                    {j.error && <p className="mt-1 max-w-[220px] truncate text-xs text-clay-600" title={j.error}>{j.error}</p>}
                  </td>
                  <td className="px-5 py-3 text-ink-500">{fmt(j.scheduledAt || j.createdAt)}</td>
                  <td className="px-5 py-3">
                    {j.resultUrl ? (
                      <a href={j.resultUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-clay-600 hover:underline">Open <ArrowRight width="13" height="13" /></a>
                    ) : <span className="text-ink-400">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
