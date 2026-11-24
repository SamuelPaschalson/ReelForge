import { useEffect, useState } from "react";
import { listAssets } from "../../api.js";
import ClipCard from "../../components/ClipCard.jsx";
import ClipModal from "../../components/ClipModal.jsx";
import { useUI } from "../../ui/UIProvider.jsx";
import { Spinner, FilmIcon } from "../../components/Icons.jsx";

const ASPECTS = ["all", "9:16", "4:5", "1:1", "16:9"];

export default function AssetsView() {
  const { openAuth } = useUI();
  const [assets, setAssets] = useState(null);
  const [clip, setClip] = useState(null);
  const [filter, setFilter] = useState("all");

  useEffect(() => { listAssets().then(setAssets).catch(() => setAssets([])); }, []);

  const shown = (assets || []).filter((a) => filter === "all" || a.aspect === filter);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-500">Every clip you've generated, in one place — preview, download or publish.</p>
        <div className="flex gap-2">
          {ASPECTS.map((a) => (
            <button key={a} onClick={() => setFilter(a)} className={`chip ${filter === a ? "chip-on" : "chip-off"}`}>{a === "all" ? "All" : a}</button>
          ))}
        </div>
      </div>

      {assets === null ? (
        <div className="grid place-items-center py-24 text-clay"><Spinner width="26" height="26" /></div>
      ) : shown.length === 0 ? (
        <div className="card flex flex-col items-center p-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-cream-100 text-ink-400"><FilmIcon width="24" height="24" /></span>
          <h2 className="mt-5 text-xl font-semibold">No assets yet</h2>
          <p className="mt-2 max-w-sm text-sm text-ink-500">Clips you generate will collect here as a reusable library.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((a, i) => <ClipCard key={`${a.projectId}-${a.id}`} clip={a} index={i} onOpen={setClip} />)}
        </div>
      )}

      <ClipModal clip={clip} projectId={clip?.projectId} onClose={() => setClip(null)} onSignIn={openAuth} />
    </div>
  );
}
