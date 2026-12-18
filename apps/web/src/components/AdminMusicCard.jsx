import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import ConfirmAction from "./ConfirmAction.jsx";
import VoicePreview from "./VoicePreview.jsx";
import { Spinner, TrashIcon, UploadIcon } from "./Icons.jsx";

// Admin: the background music library. Tracks you have the rights to (for example from
// Pixabay Music or the YouTube Audio Library under their licences). Users pick them in
// New project next to RinDrow's own generated tracks.
const MOODS = [["calm", "Calm"], ["upbeat", "Upbeat"], ["dramatic", "Dramatic"]];

export default function AdminMusicCard() {
  const [tracks, setTracks] = useState(null);
  const [form, setForm] = useState({ title: "", mood: "calm", credit: "" });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const input = useRef(null);
  const load = () => api.music().then((r) => setTracks(r.tracks || [])).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!file || !form.title.trim()) return setError("Choose a file and give it a title.");
    setBusy(true); setError(null);
    try {
      await api.addMusic(file, { ...form, title: form.title.trim(), credit: form.credit.trim() });
      setFile(null); setForm({ title: "", mood: form.mood, credit: "" });
      if (input.current) input.current.value = "";
      await load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const remove = async (id) => {
    try { await api.deleteMusic(id); await load(); } catch (e) { setError(e.message); }
  };

  return (
    <div className="card mb-5 p-5 sm:p-6">
      <h3 className="font-display text-lg font-bold">Music library</h3>
      <p className="mt-1 text-sm text-ink-500">
        Background music users can pick in New project, next to RinDrow's own Calm, Upbeat and Dramatic tracks (those are made by code, so nobody can claim them).
        Only add tracks you have the rights to, such as Pixabay Music or the YouTube Audio Library under their licences. MP3, WAV, M4A or OGG, up to 20 MB.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <label className="grid gap-1 text-xs font-semibold text-ink-500">Title
          <input className="input" maxLength={60} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="e.g. Morning light" />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-ink-500">Credit (if the licence asks)
          <input className="input" maxLength={120} value={form.credit} onChange={(e) => setForm((f) => ({ ...f, credit: e.target.value }))} placeholder="Artist (Pixabay)" />
        </label>
        <div className="grid gap-1 text-xs font-semibold text-ink-500">Mood
          <div className="flex gap-1.5">
            {MOODS.map(([id, label]) => (
              <button key={id} type="button" onClick={() => setForm((f) => ({ ...f, mood: id }))}
                className={`chip ${form.mood === id ? "chip-on" : "chip-off"}`}>{label}</button>
            ))}
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-ghost px-4 py-2.5 text-sm" onClick={() => input.current?.click()}>
            <UploadIcon width="15" height="15" /> {file ? file.name.slice(0, 18) : "Choose file"}
          </button>
          <button type="button" className="btn-primary px-4 py-2.5 text-sm" disabled={busy} onClick={add}>
            {busy ? <Spinner width="15" height="15" /> : "Add"}
          </button>
        </div>
        <input ref={input} type="file" accept="audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/ogg,.mp3,.wav,.m4a,.ogg" className="hidden"
          onChange={(e) => setFile(e.target.files?.[0] || null)} />
      </div>
      {error && <p className="mt-3 text-sm text-magenta">{error}</p>}
      <div className="mt-5">
        {tracks === null ? <Spinner width="18" height="18" /> : !tracks.length ? (
          <p className="text-sm text-ink-400">No tracks yet. Users still get RinDrow's own tracks.</p>
        ) : (
          <ul className="grid gap-2">
            {tracks.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-cream-50 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{t.title}</span>
                  <span className="block truncate text-xs text-ink-400">{t.mood}{t.credit ? ` · ${t.credit}` : ""}</span>
                </span>
                <VoicePreview src={`/api/music/${encodeURIComponent(t.id)}/preview`} what="track" />
                <ConfirmAction title="Remove this track?" body="Videos already made keep it. New projects can't pick it." confirmLabel="Remove"
                  onConfirm={() => remove(t.id)} ariaLabel="Remove track"
                  buttonClass="grid h-8 w-8 place-items-center rounded-full text-ink-400 hover:bg-magenta-100 hover:text-magenta">
                  <TrashIcon width="15" height="15" />
                </ConfirmAction>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
