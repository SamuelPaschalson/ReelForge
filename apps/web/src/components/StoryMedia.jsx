import { useEffect, useRef } from "react";
import { api } from "../api.js";
import { PlusIcon, Spinner, XIcon } from "./Icons.jsx";

export const STORY_MEDIA_MAX = 20;

// The script as the narrator reads it: one line per sentence (the same split the engine uses).
export function scriptLines(text) {
  return String(text || "").split(/(?<=[.!?\u3002\uff01\uff1f])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

let seq = 0;

// Your own images and clips for a story. Each one uploads as soon as it's picked and can be
// pinned to a line of your script, or left on Auto (spread over the video in the order added).
export default function StoryMedia({ items, onChange, lines }) {
  const fileRef = useRef(null);
  const latest = useRef(items);
  latest.current = items;
  const update = (key, patch) => onChange(latest.current.map((m) => (m.key === key ? { ...m, ...patch } : m)));

  useEffect(() => () => latest.current.forEach((m) => m.preview && URL.revokeObjectURL(m.preview)), []);

  const add = (files) => {
    const room = STORY_MEDIA_MAX - latest.current.length;
    const picked = [...files].slice(0, Math.max(0, room)).map((f) => ({
      key: `sm${++seq}`, file: f, name: f.name, kind: f.type.startsWith("video/") ? "clip" : "image",
      preview: URL.createObjectURL(f), line: null, status: "uploading", id: null, error: null,
    }));
    if (!picked.length) return;
    onChange([...latest.current, ...picked]);
    for (const m of picked) {
      api.uploadStoryMedia(m.file)
        .then((r) => update(m.key, { status: "ready", id: r.id, kind: r.kind }))
        .catch((e) => update(m.key, { status: "error", error: e.message }));
    }
  };
  const remove = (key) => {
    const m = latest.current.find((x) => x.key === key);
    if (m?.preview) URL.revokeObjectURL(m.preview);
    onChange(latest.current.filter((x) => x.key !== key));
  };

  return (
    <div className="min-w-0 rounded-2xl border border-line bg-cream-50 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink-800">Your images and clips <span className="font-normal text-ink-400">(optional)</span></p>
          <p className="text-xs text-ink-400">Used instead of stock footage. Images move slowly and fade into each other; clips keep their background sound, and talking is muted. Metadata is removed on upload.</p>
        </div>
        <button type="button" className="btn-ghost shrink-0 px-3 py-2 text-sm" disabled={items.length >= STORY_MEDIA_MAX}
          onClick={() => fileRef.current?.click()}>
          <PlusIcon width="16" height="16" /> Add
        </button>
        <input ref={fileRef} type="file" multiple className="hidden" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm"
          onChange={(e) => { const f = e.target.files; if (f?.length) add(f); e.target.value = ""; }} />
      </div>
      {items.length > 0 && (
        <ul className="mt-3 grid min-w-0 grid-cols-1 gap-2">
          {items.map((m, i) => (
            <li key={m.key} className="flex items-center gap-3 rounded-xl bg-white p-2 shadow-soft">
              <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-lg bg-ink-100">
                {m.kind === "clip"
                  ? <video src={m.preview} muted className="h-full w-full object-cover" />
                  : <img src={m.preview} alt="" className="h-full w-full object-cover" />}
                {m.status === "uploading" && <span className="absolute inset-0 grid place-items-center bg-ink/40 text-cream-50"><Spinner width="18" height="18" /></span>}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-ink-700">{i + 1}. {m.name}</p>
                {m.status === "error"
                  ? <p className="text-xs text-magenta">{m.error || "Upload failed."}</p>
                  : (
                    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
                      <label className="flex min-w-0 flex-1 basis-48 items-center gap-1.5">
                        <span className="shrink-0 whitespace-nowrap">Shows on</span>
                        <select className="input w-full min-w-0 truncate py-1 text-xs" value={m.line ?? ""} aria-label={`Where ${m.name} shows`}
                          onChange={(e) => update(m.key, { line: e.target.value === "" ? null : Number(e.target.value) })}>
                          <option value="">Auto (in order)</option>
                          {lines.map((t, n) => <option key={n} value={n}>Line {n + 1}: {t.length > 40 ? `${t.slice(0, 40)}…` : t}</option>)}
                        </select>
                      </label>
                      {m.kind === "clip" && (
                        <label className="flex shrink-0 items-center gap-1.5"
                          title="Auto keeps background sound (splashes, crowds, wind) quietly under the narration and mutes clips with talking">
                          <span className="whitespace-nowrap">Sound</span>
                          <select className="input w-auto py-1 text-xs" value={m.sound || "auto"} aria-label={`Sound of ${m.name}`}
                            onChange={(e) => update(m.key, { sound: e.target.value })}>
                            <option value="auto">Auto</option>
                            <option value="off">Off</option>
                          </select>
                        </label>
                      )}
                    </div>
                  )}
              </div>
              <button type="button" className="rounded-full p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink" aria-label={`Remove ${m.name}`} onClick={() => remove(m.key)}>
                <XIcon width="16" height="16" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && (
        <p className="mt-2 text-xs text-ink-400">
          {lines.length ? "Pin an image to a line, or leave it on Auto. " : ""}With one image or clip for every 3 scenes or more, the whole video uses yours; otherwise stock footage fills the rest.
        </p>
      )}
    </div>
  );
}
