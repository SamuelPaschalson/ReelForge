import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { MusicField, RECAP_VOICES } from "./Uploader.jsx";
import { InfoIcon, RefreshIcon, Spinner, TrashIcon, XIcon } from "./Icons.jsx";

// Recap Studio: an optional edit after the recap is done. Change a line's words (only that
// line is re-voiced), drop a line, show other footage for it, or change the voice and music.
// Then the recap is made again, reusing everything that didn't change.
const SHOT_LABELS = [["keep", "As made"], ["next", "Next scene"], ["stock", "Stock footage"]];

export default function RecapStudio({ project, onClose, onStarted }) {
  const [data, setData] = useState(null);
  const [rows, setRows] = useState([]);
  const [voice, setVoice] = useState("");
  const [music, setMusic] = useState("off");
  const [tracks, setTracks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.studio(project.id).then((d) => {
      setData(d);
      setRows(d.lines.map((l) => ({ ...l, deleted: false, orig: l.text, origShot: l.shot })));
      setVoice(d.voice);
      setMusic(d.music);
    }).catch((e) => setError(e.message));
    api.music().then((r) => setTracks(r.tracks || [])).catch(() => {});
  }, [project.id]);

  const set = (i, patch) => setRows((rs) => rs.map((r) => (r.i === i ? { ...r, ...patch } : r)));
  const edits = useMemo(() => rows.filter((r) => r.deleted || r.text.trim() !== r.orig || r.shot !== r.origShot).length, [rows]);
  const changed = edits > 0 || (data && (voice !== data.voice || music !== data.music));
  const voices = RECAP_VOICES.some(([id]) => id === data?.voice) ? RECAP_VOICES : [[data?.voice, "The recap's voice"], ...RECAP_VOICES];

  async function render() {
    setBusy(true);
    setError(null);
    try {
      await api.saveStudio(project.id, {
        lines: rows.filter((r) => !r.deleted).map((r) => ({ from: r.i, text: r.text, shot: r.shot })),
        voice, music,
      });
      onStarted?.();
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="card mb-6 animate-fade-up p-5 sm:p-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-bold">Recap Studio</h3>
          <p className="text-xs text-ink-400">Change any line, drop lines, or pick other footage, then make the recap again. Lines you don't touch keep their voice, so it's quicker than the first time.</p>
        </div>
        <button type="button" onClick={onClose} className="btn-ghost px-3 py-1.5 text-sm" disabled={busy}><XIcon width="14" height="14" /> Close</button>
      </div>

      {!data && !error && <p className="mt-4 flex items-center gap-2 text-sm text-ink-500"><Spinner width="15" height="15" /> Loading the script…</p>}
      {data && (
        <>
          <ol className="mt-4 max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {rows.map((r, n) => (
              <li key={r.i} className={`rounded-xl px-3 py-2.5 ${r.deleted ? "bg-cream-100 opacity-60" : r.text.trim() !== r.orig || r.shot !== r.origShot ? "bg-clay-100/50" : "bg-cream-50"}`}>
                <div className="flex items-start gap-2">
                  <span className="mt-2 w-6 shrink-0 text-right text-xs font-bold tabular-nums text-ink-400">{n + 1}</span>
                  {r.deleted ? (
                    <p className="min-w-0 flex-1 py-1.5 text-sm text-ink-500 line-through">{r.orig}</p>
                  ) : (
                    <textarea className="input min-h-[44px] min-w-0 flex-1 resize-y py-1.5 text-sm" rows={2} maxLength={400}
                      value={r.text} onChange={(e) => set(r.i, { text: e.target.value })} aria-label={`Line ${n + 1}`} />
                  )}
                  <button type="button" onClick={() => set(r.i, { deleted: !r.deleted })} disabled={busy}
                    title={r.deleted ? "Bring the line back" : "Delete this line"} aria-label={r.deleted ? "Bring the line back" : "Delete this line"}
                    className="mt-1.5 shrink-0 cursor-pointer rounded-lg p-1.5 text-ink-400 hover:bg-white hover:text-ink">
                    {r.deleted ? <RefreshIcon width="15" height="15" /> : <TrashIcon width="15" height="15" />}
                  </button>
                </div>
                {!r.deleted && (
                  <div className="ml-8 mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-ink-400">Shot:</span>
                    {SHOT_LABELS.map(([id, label]) => {
                      const off = id === "stock" && !data.brollReady;
                      return (
                        <button key={id} type="button" disabled={off || busy} onClick={() => set(r.i, { shot: id })}
                          title={off ? "Needs a stock footage key (Admin > B-roll stock footage)" : undefined}
                          className={`chip px-2.5 py-1 text-xs ${r.shot === id ? "chip-on" : "chip-off"} disabled:cursor-not-allowed disabled:opacity-50`}>{label}</button>
                      );
                    })}
                    {r.text.trim() !== r.orig && <button type="button" onClick={() => set(r.i, { text: r.orig })} className="text-xs font-semibold text-clay-600 hover:underline">Undo words</button>}
                    {r.moment && <span className="text-xs text-ink-400">Then the film plays: "{r.moment}"</span>}
                  </div>
                )}
              </li>
            ))}
          </ol>

          <div className="mt-5 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
            <label className="block">
              <span className="label">Voice</span>
              <select className="input" value={voice} onChange={(e) => setVoice(e.target.value)} disabled={busy}>
                {voices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              {voice !== data.voice && <span className="mt-1 block text-xs text-ink-400">A new voice re-records every line.</span>}
            </label>
            <MusicField value={music} onChange={setMusic} tracks={tracks} mode="recap" />
          </div>

          <p className="mt-4 flex items-start gap-2 text-xs text-ink-500">
            <InfoIcon width="14" height="14" className="mt-px shrink-0 text-clay" />
            The recap, its captions and its copy for Shorts are made again. Shorts already made aren't changed.
          </p>
          {error && <p className="mt-3 text-sm text-magenta">{error}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary px-5 py-2.5 text-sm" onClick={render} disabled={busy || !changed}>
              {busy && <Spinner width="16" height="16" />} Make it again with my edits · {data.cost} credits
            </button>
            <span className="text-xs text-ink-400">
              {changed ? `${edits} line${edits === 1 ? "" : "s"} changed${voice !== data.voice ? ", new voice" : ""}${music !== data.music ? ", new music" : ""}` : "Nothing changed yet"}
            </span>
          </div>
        </>
      )}
      {!data && error && <p className="mt-4 text-sm text-magenta">{error}</p>}
    </div>
  );
}
