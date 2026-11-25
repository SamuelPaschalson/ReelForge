import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { RefreshIcon, Spinner } from "./Icons.jsx";

// Trim a clip against the original video and fix caption words, then
// re-render just this clip. Words are keyed by their start time (ms).

const fmt = (s) => {
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, "0")}`;
};

function Nudge({ onClick, children, label }) {
  return (
    <button type="button" onClick={onClick} aria-label={label}
      className="rounded-full border border-line bg-white px-2.5 py-1 text-xs font-bold text-ink-600 transition hover:border-clay/40 hover:text-clay-600 active:scale-95">
      {children}
    </button>
  );
}

export default function ClipEditor({ projectId, clip, onSaved }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [over, setOver] = useState({});
  const [editing, setEditing] = useState(null); // word ms being edited
  const [busy, setBusy] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const videoRef = useRef(null);
  const barRef = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    setData(null);
    setError(null);
    api.clipEditor(projectId, clip.id)
      .then((d) => { setData(d); setStart(d.start); setEnd(d.end); setOver(d.overrides || {}); })
      .catch((e) => setError(e.message));
  }, [projectId, clip.id]);

  // Loop the preview inside the trim range.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !data) return undefined;
    const onTime = () => {
      setPlayhead(v.currentTime);
      if (v.currentTime >= end || v.currentTime < start - 0.5) v.currentTime = start;
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [data, start, end]);

  const words = useMemo(() => (data?.words || []).filter((w) => w.end > start && w.start < end), [data, start, end]);
  const changed = data && (Math.abs(start - data.start) > 0.01 || Math.abs(end - data.end) > 0.01 ||
    JSON.stringify(over) !== JSON.stringify(data.overrides || {}));

  if (error) return <p className="rounded-xl border border-magenta/30 bg-magenta-100 p-3 text-sm text-magenta">{error}</p>;
  if (!data) return <div className="grid place-items-center py-12 text-clay"><Spinner width="22" height="22" /></div>;

  const span = Math.max(1, data.to - data.from);
  const pct = (t) => `${((t - data.from) / span) * 100}%`;
  const clampStart = (v) => Math.max(data.from, Math.min(v, end - 3));
  const clampEnd = (v) => Math.min(data.to, Math.max(v, start + 3));
  const timeAt = (clientX) => {
    const r = barRef.current.getBoundingClientRect();
    return data.from + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * span;
  };
  const onDown = (which) => (e) => {
    e.preventDefault();
    drag.current = which;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (!drag.current) return;
    const t = Math.round(timeAt(e.clientX) * 10) / 10;
    if (drag.current === "start") setStart(clampStart(t));
    else setEnd(clampEnd(t));
  };
  const onUp = () => {
    if (drag.current && videoRef.current) videoRef.current.currentTime = drag.current === "start" ? start : Math.max(start, end - 2);
    drag.current = null;
  };

  async function save(reset = false) {
    setBusy(true);
    setError(null);
    try {
      await api.editClip(projectId, clip.id, reset ? { reset: true } : { start, end, words: over });
      onSaved?.();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  const textOf = (w) => (w.ms in over ? over[w.ms] : w.text);

  return (
    <div className="space-y-4 text-sm">
      <video ref={videoRef} src={`/api/projects/${projectId}/source#t=${start}`} controls playsInline preload="metadata"
        onLoadedMetadata={(e) => { e.currentTarget.currentTime = start; }}
        className="aspect-video w-full rounded-xl bg-black object-contain" />

      {/* Trim bar over the surrounding part of the original video */}
      <div>
        <div className="flex items-center justify-between">
          <p className="label">Trim</p>
          <span className="text-xs font-bold tabular-nums text-ink-600">{fmt(start)} to {fmt(end)} · {(end - start).toFixed(1)}s</span>
        </div>
        <div ref={barRef} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}
          className="relative mt-2 h-12 touch-none select-none rounded-xl bg-cream-100 ring-1 ring-line">
          {data.words.map((w) => (
            <span key={w.ms} className="absolute top-1/2 h-3 w-[2px] -translate-y-1/2 rounded bg-ink/15" style={{ left: pct(w.start) }} />
          ))}
          <span className="absolute inset-y-0 rounded-lg bg-clay/15 ring-2 ring-clay" style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }} />
          <span className="pointer-events-none absolute inset-y-0 w-[2px] bg-magenta" style={{ left: pct(Math.min(Math.max(playhead, data.from), data.to)) }} />
          {[["start", start], ["end", end]].map(([which, t]) => (
            <button key={which} type="button" aria-label={`Drag ${which}`} onPointerDown={onDown(which)}
              className="absolute top-1/2 grid h-14 w-4 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize place-items-center rounded-md bg-clay text-white shadow-clay"
              style={{ left: pct(t) }}>
              <span className="h-5 w-[2px] rounded bg-white/80" />
            </button>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-bold text-ink-500">Start</span>
          <Nudge label="Start earlier" onClick={() => setStart(clampStart(start - 0.5))}>−0.5s</Nudge>
          <Nudge label="Start later" onClick={() => setStart(clampStart(start + 0.5))}>+0.5s</Nudge>
          <Nudge label="Start at playhead" onClick={() => setStart(clampStart(playhead))}>at playhead</Nudge>
          <span className="ml-3 mr-1 text-xs font-bold text-ink-500">End</span>
          <Nudge label="End earlier" onClick={() => setEnd(clampEnd(end - 0.5))}>−0.5s</Nudge>
          <Nudge label="End later" onClick={() => setEnd(clampEnd(end + 0.5))}>+0.5s</Nudge>
          <Nudge label="End at playhead" onClick={() => setEnd(clampEnd(playhead))}>at playhead</Nudge>
        </div>
      </div>

      {/* Caption words */}
      <div>
        <p className="label">Captions <span className="normal-case tracking-normal text-ink-400">click a word to fix it · clear it to remove</span></p>
        <div className="flex max-h-48 flex-wrap gap-1.5 overflow-auto rounded-xl border border-line bg-cream-50 p-3 leading-none">
          {words.length === 0 && <span className="text-ink-400">No speech in this range.</span>}
          {words.map((w) => {
            const t = textOf(w);
            const changedWord = w.ms in over;
            return editing === w.ms ? (
              <input key={w.ms} autoFocus defaultValue={t} maxLength={40}
                onBlur={(e) => { const v = e.target.value.trim(); setOver((o) => { const n = { ...o }; if (v === w.text) delete n[w.ms]; else n[w.ms] = v; return n; }); setEditing(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }}
                className="w-28 rounded-lg border border-clay bg-white px-2 py-1.5 text-sm font-semibold outline-none" />
            ) : (
              <button key={w.ms} type="button" onClick={() => setEditing(w.ms)}
                onDoubleClick={() => videoRef.current && (videoRef.current.currentTime = w.start)}
                title={`${fmt(w.start)} · double-click to jump here`}
                className={`rounded-lg px-2 py-1.5 text-sm font-semibold transition ${changedWord ? (t ? "bg-honey/25 text-ink ring-1 ring-honey" : "bg-magenta-100 text-magenta line-through") : "bg-white text-ink-700 ring-1 ring-line hover:ring-clay/40"}`}>
                {t || w.text}
              </button>
            );
          })}
        </div>
      </div>

      {error && <p className="rounded-xl border border-magenta/30 bg-magenta-100 p-3 text-magenta">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => save(false)} disabled={!changed || busy} className="btn-primary px-5 py-2.5 text-sm">
          {busy ? <Spinner width="16" height="16" /> : <RefreshIcon width="16" height="16" />} Save and re-render this clip
        </button>
        {data.edited && (
          <button type="button" onClick={() => save(true)} disabled={busy} className="btn-ghost">Undo all edits</button>
        )}
        <span className="text-xs text-ink-400">Only this clip is re-rendered. The transcript is reused.</span>
      </div>
    </div>
  );
}
