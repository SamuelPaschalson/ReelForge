import { useEffect, useMemo, useRef, useState } from "react";
import ReactionRecorder from "./ReactionRecorder.jsx";
import { api } from "../api.js";
import { SMART_LAYOUTS } from "./Uploader.jsx";
import { RefreshIcon, Spinner } from "./Icons.jsx";

// Trim a clip against the original video and fix caption words, then
// re-render just this clip. Words are keyed by their start time (ms).

const fmt = (s) => {
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, "0")}`;
};

// Hear a sound from the bank (the same files the render uses).
export function playSound(kind) {
  const one = (k, delay = 0) => setTimeout(() => { const a = new Audio(`/sfx/${k}.flac`); a.volume = 0.8; a.play().catch(() => {}); }, delay);
  if (kind === "intensify") { one("riser"); one("boom", 1150); } else one(kind);
}
const SOUND_DOT = { intensify: "bg-magenta", boom: "bg-clay", bass: "bg-clay", impact: "bg-clay", riser: "bg-honey" };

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
  const [sounds, setSounds] = useState([]);
  const [soundsDirty, setSoundsDirty] = useState(false);
  const [mirror, setMirror] = useState(null);       // null = follow the project
  const [layout, setLayout] = useState(null);       // smart layout locked on this clip; null = project
  const [recording, setRecording] = useState(false);
  const [reaction, setReaction] = useState(null);   // { file, pos, audio, original } or null
  const [rxBusy, setRxBusy] = useState(false);
  const [texts, setTexts] = useState([]);           // text on the clip, source time
  const [extraDirty, setExtraDirty] = useState(false);
  const [soundsAuto, setSoundsAuto] = useState(false); // "back to automatic" chosen
  const [addKind, setAddKind] = useState("boom");
  const [brolls, setBrolls] = useState([]);          // cutaways {t (clip s), query}
  const [brollDirty, setBrollDirty] = useState(false);
  const [brollAuto, setBrollAuto] = useState(false);  // "back to automatic" chosen
  const videoRef = useRef(null);
  const barRef = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    setData(null);
    setError(null);
    api.clipEditor(projectId, clip.id)
      .then((d) => {
        setData(d); setStart(d.start); setEnd(d.end); setOver(d.overrides || {});
        setSounds(d.sounds || []); setSoundsDirty(false); setSoundsAuto(false);
        setMirror(d.mirror ?? null); setLayout(d.layout ?? null); setReaction(d.reaction || null); setTexts(d.texts || []); setExtraDirty(false);
        setBrolls(d.broll || []); setBrollDirty(false); setBrollAuto(false);
      })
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
    JSON.stringify(over) !== JSON.stringify(data.overrides || {}) || soundsDirty || extraDirty);
  const setSoundList = (fn) => { setSounds((list) => fn(list).sort((a, b) => a.t - b.t)); setSoundsDirty(true); setSoundsAuto(false); };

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
      await api.editClip(projectId, clip.id, reset ? { reset: true } : {
        start, end, words: over,
        ...(soundsDirty ? { sounds: soundsAuto ? null : sounds } : {}),
        ...(brollDirty ? { broll: brollAuto ? null : brolls.filter((b) => b.query.trim()).map((b) => ({ t: b.t, query: b.query.trim() })) } : {}),
        ...(extraDirty ? { mirror, texts, layout: layout ?? null, reaction: reaction ? { pos: reaction.pos, audio: reaction.audio } : null } : {}),
      });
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
          {sounds.filter((x) => x.t >= data.from && x.t <= data.to).map((x, i) => (
            <span key={`${x.t}-${i}`} title={x.kind} className={`pointer-events-none absolute bottom-1 h-2.5 w-2.5 -translate-x-1/2 rounded-full ring-2 ring-white ${SOUND_DOT[x.kind] || "bg-ink-500"}`}
              style={{ left: pct(x.t) }} />
          ))}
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

      {/* Mirror */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-cream-50 px-3 py-2.5">
        <div>
          <p className="text-sm font-bold text-ink">Mirror this clip</p>
          <p className="text-xs text-ink-400">Flips the picture left to right. Captions, text and the watermark stay readable.</p>
        </div>
        <div className="flex gap-1.5">
          {[[null, `Project (${data.projectMirror ? "on" : "off"})`], [true, "On"], [false, "Off"]].map(([v, label]) => (
            <button key={String(v)} type="button" onClick={() => { setMirror(v); setExtraDirty(true); }}
              className={`chip px-3 py-1 text-xs ${mirror === v ? "chip-on" : "chip-off"}`}>{label}</button>
          ))}
        </div>
      </div>

      {/* Layout */}
      <div className="rounded-xl border border-line bg-cream-50 px-3 py-2.5">
        <p className="text-sm font-bold text-ink">Layout for this clip</p>
        <p className="text-xs text-ink-400">Smart layouts change the frame as people talk. Lock one, or let us mix them.</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[[null, data.projectLayout ? "Project" : "Project framing"], ...SMART_LAYOUTS.map(([id, label]) => [id, label])].map(([v, label]) => (
            <button key={String(v)} type="button" onClick={() => { setLayout(v); setExtraDirty(true); }}
              className={`chip px-3 py-1 text-xs ${layout === v ? "chip-on" : "chip-off"}`}>{label}</button>
          ))}
        </div>
      </div>

      {/* Reaction video */}
      <div className="rounded-xl border border-line bg-cream-50 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-ink">Your reaction</p>
            <p className="text-xs text-ink-400">Record yourself while the clip plays, or upload a video. It plays from the start of the clip.</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => setRecording(true)} disabled={rxBusy}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-magenta px-3 py-1 text-xs font-bold text-white transition-colors hover:bg-[#e8206a] disabled:opacity-60">
            <span className="h-2 w-2 rounded-full bg-white" /> {reaction ? "Record again" : "Record reaction"}
          </button>
          <label className={`chip chip-off cursor-pointer px-3 py-1 text-xs ${rxBusy ? "pointer-events-none opacity-60" : ""}`}>
            {rxBusy ? "Uploading…" : reaction ? "Replace video" : "+ Upload reaction"}
            <input type="file" accept="video/mp4,video/quicktime,video/webm,.mkv,.m4v" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              setRxBusy(true); setError(null);
              try {
                const fd = new FormData(); fd.append("file", f);
                const r = await fetch(`/api/projects/${projectId}/clips/${clip.id}/reaction`, { method: "POST", body: fd });
                const j = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(j.error || "Upload failed.");
                setReaction(j.reaction); setExtraDirty(true);
              } catch (err) { setError(err.message); } finally { setRxBusy(false); }
            }} />
          </label>
          </div>
          {recording && (
            <ReactionRecorder clipUrl={clip.videoUrl} projectId={projectId} clipId={clip.id}
              onAttached={(rx) => { setReaction(rx); setExtraDirty(true); }} onClose={() => setRecording(false)} />
          )}
        </div>
        {reaction?.baked && !reaction?.file && (
          <p className="mt-2 rounded-lg bg-honey/10 px-2.5 py-2 text-xs text-ink-600">
            <b className="text-ink">Your reaction is in this clip.</b> We don't keep recordings, so it was deleted after the clip was made. Restyling the project leaves this clip as it is. Saving new edits to this clip re-renders it without the reaction, unless you record or upload a new one.
          </p>
        )}
        {reaction && !(reaction.baked && !reaction.file) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 max-w-[160px] truncate text-xs font-semibold text-ink-600" title={reaction.original}>{reaction.original || "Reaction video"}</span>
            {[["tl", "Top left"], ["tr", "Top right"], ["bl", "Bottom left"], ["br", "Bottom right"], ["top", "Stacked on top"], ["bottom", "Stacked below"]].map(([v, label]) => (
              <button key={v} type="button" onClick={() => { setReaction((r) => ({ ...r, pos: v })); setExtraDirty(true); }}
                className={`chip px-2.5 py-1 text-xs ${reaction.pos === v ? "chip-on" : "chip-off"}`}>{label}</button>
            ))}
            <button type="button" onClick={() => { setReaction((r) => ({ ...r, audio: r.audio === "mute" ? "mix" : "mute" })); setExtraDirty(true); }}
              className="chip chip-off px-2.5 py-1 text-xs">{reaction.audio === "mute" ? "Your audio: off" : "Your audio: mixed in"}</button>
            <button type="button" onClick={() => { setReaction(null); setExtraDirty(true); }} className="ml-auto text-xs font-semibold text-ink-400 hover:text-magenta">Remove</button>
          </div>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-ink-400">Your own commentary makes a clip more original. Platforms decide monetization on their own rules, so post content you have the rights to and add real commentary.</p>
      </div>

      {/* Text on the clip */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="label">Text on the clip <span className="normal-case tracking-normal text-ink-400">a hook, a call to action, a name: up to 10 lines</span></p>
          {texts.length < 10 && (
            <Nudge label="Add text at playhead" onClick={() => {
              const s0 = Math.round(Math.min(Math.max(playhead, start), end - 0.5) * 10) / 10;
              setTexts((l) => [...l, { text: "", start: s0, end: Math.min(end, s0 + 3), pos: "top", style: "box" }]);
              setExtraDirty(true);
            }}>+ Add text at playhead</Nudge>
          )}
        </div>
        {texts.length === 0 && <p className="text-xs text-ink-400">Play to the moment you want, then add text. It shows for 3 seconds; change the times below.</p>}
        <div className="space-y-2">
          {texts.map((t, i) => {
            const upd = (patch) => { setTexts((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x))); setExtraDirty(true); };
            return (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-2">
                <input className="input min-w-[180px] flex-1 py-1.5 text-sm" maxLength={80} value={t.text} placeholder="Type your text"
                  onChange={(e) => upd({ text: e.target.value })} />
                <span className="text-xs text-ink-400">from</span>
                <input type="number" step="0.1" className="input w-20 py-1.5 text-sm tabular-nums" value={Math.round((t.start - start) * 10) / 10}
                  onChange={(e) => upd({ start: Math.max(start, start + (Number(e.target.value) || 0)) })} />
                <span className="text-xs text-ink-400">to</span>
                <input type="number" step="0.1" className="input w-20 py-1.5 text-sm tabular-nums" value={Math.round((t.end - start) * 10) / 10}
                  onChange={(e) => upd({ end: Math.min(end, start + (Number(e.target.value) || 0)) })} />
                <select value={t.pos} onChange={(e) => upd({ pos: e.target.value })} className="rounded-full border border-line bg-white px-2 py-1.5 text-xs font-bold">
                  <option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option>
                </select>
                <select value={t.style} onChange={(e) => upd({ style: e.target.value })} className="rounded-full border border-line bg-white px-2 py-1.5 text-xs font-bold">
                  <option value="box">Boxed</option><option value="bold">Bold outline</option>
                </select>
                <button type="button" aria-label="Remove text" onClick={() => { setTexts((l) => l.filter((_, j) => j !== i)); setExtraDirty(true); }}
                  className="grid h-7 w-7 place-items-center rounded-full text-ink-400 hover:bg-magenta-100 hover:text-magenta">×</button>
              </div>
            );
          })}
        </div>
      </div>

      {/* B-roll cutaways */}
      {(data.brollOn || data.brollCustom || brolls.length > 0) && data.brollReady && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label">B-roll <span className="normal-case tracking-normal text-ink-400">
              {brollAuto ? "back to automatic on save" : data.brollCustom || brollDirty ? "your picks" : "stock footage picked automatically · change the search words"}
            </span></p>
            <div className="flex items-center gap-3">
              {(data.brollCustom || brollDirty) && !brollAuto && (
                <button type="button" onClick={() => { setBrollAuto(true); setBrollDirty(true); }} className="text-xs font-semibold text-clay-600 hover:underline">Back to automatic</button>
              )}
              {brolls.length < 8 && (
                <Nudge label="Add B-roll at playhead" onClick={() => {
                  const t = Math.round(Math.max(0, Math.min(playhead, end - 1.5) - start) * 10) / 10;
                  setBrolls((l) => [...l, { t, query: "" }].sort((a, b) => a.t - b.t)); setBrollDirty(true); setBrollAuto(false);
                }}>+ Add at playhead</Nudge>
              )}
            </div>
          </div>
          {brolls.length === 0 && <p className="text-xs text-ink-400">No cutaways in this clip. Play to a moment and add one: type what the footage should show, like "city at night".</p>}
          <div className="space-y-2">
            {brolls.map((b, i) => {
              const upd = (patch) => { setBrolls((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x))); setBrollDirty(true); setBrollAuto(false); };
              return (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-2">
                  <span className="text-xs text-ink-400">at</span>
                  <input type="number" step="0.1" min="0" className="input w-20 py-1.5 text-sm tabular-nums" value={b.t}
                    onChange={(e) => upd({ t: Math.max(0, Math.round((Number(e.target.value) || 0) * 10) / 10) })} />
                  <span className="text-xs text-ink-400">s, show</span>
                  <input className="input min-w-[160px] flex-1 py-1.5 text-sm" maxLength={40} value={b.query} placeholder="e.g. ocean waves"
                    onChange={(e) => upd({ query: e.target.value })} />
                  <button type="button" aria-label="Remove cutaway" onClick={() => { setBrolls((l) => l.filter((_, j) => j !== i)); setBrollDirty(true); setBrollAuto(false); }}
                    className="grid h-7 w-7 place-items-center rounded-full text-ink-400 hover:bg-magenta-100 hover:text-magenta">×</button>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-ink-400">Each cutaway lasts up to 3 seconds. Your voice and captions carry on over it. Footage from Pexels and Pixabay, free for commercial use.</p>
        </div>
      )}

      {/* Sound effects */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="label">Sounds <span className="normal-case tracking-normal text-ink-400">
            {soundsAuto ? "back to automatic on save" : data.soundsCustom || soundsDirty ? "your picks" : "picked automatically · change anything"}
          </span></p>
          {(data.soundsCustom || soundsDirty) && !soundsAuto && (
            <button type="button" onClick={() => { setSoundsAuto(true); setSoundsDirty(true); }} className="text-xs font-semibold text-clay-600 hover:underline">Back to automatic</button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {sounds.filter((x) => x.t >= start - 0.01 && x.t <= end).length === 0 && <span className="text-xs text-ink-400">No sounds in this clip yet.</span>}
          {sounds.map((x, i) => (x.t >= start - 0.01 && x.t <= end) && (
            <span key={`${x.t}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-white py-1 pl-1 pr-1.5 text-xs font-semibold ring-1 ring-line">
              <button type="button" onClick={() => playSound(x.kind)} aria-label={`Hear ${x.kind}`} title="Hear it"
                className="grid h-6 w-6 place-items-center rounded-full bg-ink text-white transition hover:bg-clay">
                <svg width="9" height="9" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.9-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z" fill="currentColor" /></svg>
              </button>
              <button type="button" onClick={() => videoRef.current && (videoRef.current.currentTime = Math.max(start, x.t - 1))} title="Jump here" className="px-1 hover:text-clay-600">
                {(data.soundKinds || []).find(([k]) => k === x.kind)?.[1] || x.kind} <span className="font-normal tabular-nums text-ink-400">{fmt(x.t - start)}</span>
              </button>
              <button type="button" onClick={() => setSoundList((l) => l.filter((_, j) => j !== i))} aria-label="Remove sound"
                className="grid h-5 w-5 place-items-center rounded-full text-ink-400 hover:bg-magenta-100 hover:text-magenta">×</button>
            </span>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <select value={addKind} onChange={(e) => setAddKind(e.target.value)} aria-label="Sound to add"
            className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-bold text-ink-700 focus:border-clay/60 focus:outline-none">
            {(data.soundKinds || []).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <Nudge label="Hear it" onClick={() => playSound(addKind)}>Hear it</Nudge>
          <Nudge label="Add at playhead" onClick={() => {
            const t = Math.round(Math.min(Math.max(playhead, start), end - 0.2) * 1000) / 1000;
            setSoundList((l) => [...l, { t, kind: addKind }]);
          }}>+ Add at playhead</Nudge>
          <span className="text-xs text-ink-400">Play the video, pause where you want it, then add. Intensify builds up into a boom with a quick zoom.</span>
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
