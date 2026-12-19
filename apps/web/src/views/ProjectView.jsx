import { useCallback, useEffect, useMemo, useState } from "react";
import { api, createProject, newIdempotencyKey, useLiveEvents, withToken } from "../api.js";
import { authApi, requireAccount, useAuth } from "../auth.js";
import VoicePreview from "../components/VoicePreview.jsx";
import { navigate } from "../router.js";
import StageTimeline from "../components/StageTimeline.jsx";
import ClipCard from "../components/ClipCard.jsx";
import ClipModal from "../components/ClipModal.jsx";
import { StatusPill, timeAgo } from "../components/ProjectTile.jsx";
import { LanguageSelect, intensityOf } from "../components/Uploader.jsx";
import ConfirmAction from "../components/ConfirmAction.jsx";
import PlatformIcon from "../components/PlatformIcon.jsx";
import CaptionPlacement from "../components/CaptionPlacement.jsx";
import { STYLE_LOOKS, CAPTION_SIZES } from "../components/CaptionPreview.jsx";
import { playPreview } from "../components/WatermarkPicker.jsx";
import NicheNote from "../components/NicheNote.jsx";
import RecapStudio from "../components/RecapStudio.jsx";

const EFFECT_HINTS = {
  hook: "Animated title over the first seconds (written by AI).",
  progress: "A thin bar along the bottom that fills as the clip plays.",
  fade: "Soft picture and sound fade at the end, so clips never cut off abruptly.",
  trim: "Starts on the first word and ends on the last. No awkward silence.",
  noise: "Cleans hum, hiss and room noise from the voice.",
  captions: "Burn captions into the video. Off gives a clean video plus a subtitle file.",
};

// Retry: gradient pill, the arrow turns on hover and spins while restarting.
function RetryButton({ onClick, busy, disabled, big = false, label = "Try again" }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`group relative inline-flex items-center gap-2 overflow-hidden rounded-full bg-clay font-bold text-white shadow-clay transition hover:shadow-[0_18px_40px_-14px_rgba(255,45,122,0.7)] active:scale-95 disabled:opacity-70 ${big ? "px-6 py-3 text-[15px]" : "px-5 py-2.5 text-sm"}`}>
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-white/25 opacity-0 transition-all duration-700 group-hover:left-[110%] group-hover:opacity-100" />
      <RefreshIcon width={big ? 18 : 16} height={big ? 18 : 16} className={`transition-transform duration-500 ${busy ? "animate-spin" : "group-hover:-rotate-180"}`} />
      {busy ? "Restarting…" : label}
    </button>
  );
}
import {
  PlusIcon, Spinner, FilmIcon, StopIcon, RefreshIcon, TrashIcon, LayersIcon, CpuIcon, InfoIcon, DownloadIcon, LinkIcon, ClockIcon,
  GaugeIcon, CopyIcon, CheckIcon, CalendarIcon, ArrowRight, CaptionsIcon,
} from "../components/Icons.jsx";

const ASPECTS = ["9:16", "4:5", "1:1", "16:9", "original"];
const STYLES = [["bold_center", "Bold pop"], ["karaoke", "Karaoke"], ["clean_lower", "Clean lower"], ["boxed", "Boxed"], ["bold_yellow", "Bold yellow"], ["neon", "Neon"], ["minimal", "Minimal"], ["impact", "Impact"]];
const FRAMING = [["auto", "Auto"], ["crop", "Face crop"], ["fit", "Fit + blur"], ["split", "Split speakers"]];
const STYLE_NAME = Object.fromEntries(STYLES);
const QUALITY = { base: "Faster", small: "Sharper", medium: "Best", "large-v3-turbo": "Best" };

function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function fmtSecs(s) {
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function eta(p, now) {
  if (!p.startedAt || !p.progress || p.progress < 4 || p.progress >= 100) return null;
  const elapsed = (now - p.startedAt) / 1000;
  const left = (elapsed * (100 - p.progress)) / p.progress;
  if (left < 45) return "less than a minute left";
  return `about ${Math.round(left / 60)} min left`;
}

function sourceTitle(p) {
  if (p.source?.title) return p.source.title;
  // Jobs started before title capture: recover it from the activity log.
  const dl = (p.log || []).find((e) => /^Downloading “.+”$/.test(e.msg));
  if (dl) return dl.msg.slice("Downloading “".length, -1);
  const n = p.source?.name || "Untitled";
  try {
    if (/^https?:/i.test(n)) {
      const u = new URL(n);
      return `${u.hostname.replace(/^www\./, "")} video`;
    }
  } catch { /* fall through */ }
  return n.replace(/\.[a-z0-9]+$/i, "");
}

function Ring({ pct }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-28 w-28 shrink-0 sm:h-32 sm:w-32">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#E2DEF0" strokeWidth="8" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="#6C47FF" strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0.02, pct / 100))} className="transition-[stroke-dashoffset] duration-700 ease-out" />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-display text-2xl font-bold tabular-nums sm:text-3xl">{pct}%</span>
    </div>
  );
}

function ActivityFeed({ log, live }) {
  const items = [...(log || [])].reverse();
  return (
    <div className="card flex min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h3 className="text-sm font-bold">Activity</h3>
        {!live && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-400"><Spinner width="12" height="12" /> Reconnecting…</span>}
      </div>
      {items.length === 0 ? (
        <p className="px-5 py-6 text-sm text-ink-400">Waiting for the first update…</p>
      ) : (
        <ol className="max-h-[26rem] overflow-y-auto px-5 py-3">
          {items.map((e, i) => (
            <li key={`${e.t}-${i}`} className="relative grid animate-slide-in grid-cols-[auto_1fr] gap-x-3 py-2">
              <span className="relative mt-1.5 flex flex-col items-center">
                <span className={`h-2 w-2 rounded-full ${i === 0 ? "bg-clay ring-4 ring-clay-100" : "bg-cream-200"}`} />
              </span>
              <div className="min-w-0">
                <p className={`text-sm ${i === 0 ? "font-semibold text-ink" : "text-ink-600"}`}>{e.msg}</p>
                <p className="whitespace-nowrap text-[11px] tabular-nums text-ink-400">
                  {new Date(e.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Details({ project, languages }) {
  const o = project.options || {};
  const rows = [
    ["Format", o.aspect],
    ...(o.quality && project.source?.kind === "url" ? [["Download quality", `${o.quality}p`]] : []),
    ["Captions", STYLE_NAME[o.captionStyle] || o.captionStyle],
    ["Framing", { auto: "Auto", crop: "Face crop", fit: "Fit + blur", split: "Split speakers" }[o.reframe || "auto"]],
    ...(o.mode === "parts"
      ? [["Made", "Sequential parts"], ["Part length", `about ${Math.floor(o.partLen / 60)}:${String(o.partLen % 60).padStart(2, "0")}`], ["Part numbers", o.partLabel === false ? "Off" : "On"]]
      : [["Clips requested", o.n], ["Clip length", o.minLen ? `${o.minLen} to ${o.maxLen} seconds` : "Auto"]]),
    ["Metadata", [o.cleanMetadata === false ? "Kept" : "Cleaned", o.creator && `by ${o.creator}`].filter(Boolean).join(" · ")],
    ["Watermark", { reelforge: "RinDrow", text: o.watermark ? `“${o.watermark}”` : "Text", logo: "Your logo" }[o.watermarkMode || (o.watermark ? "text" : "")] || "None"],
    ["Sound effects", { subtle: "Subtle", punchy: "Punchy" }[o.sfx] || "Off"],
    ["Audio", [o.trimSilence !== false && "Dead air trimmed", o.denoise && "Noise reduced"].filter(Boolean).join(" · ") || "As recorded"],
    ["Transcription", QUALITY[o.model] || o.model],
    ...(o.mode && o.mode !== "clips" ? [] : [["Edit intensity", ["As shot", "Clean", "Punchy", "Max"][intensityOf(o)] || "Custom"]]),
    ["Effects", [o.coldOpen && "Hook opener", o.pace && "Pace tightener", o.smartCuts && "Smart cuts", o.maxEdit && "Max edit", o.grade && `${o.grade[0].toUpperCase()}${o.grade.slice(1)} look`, o.hookTitle !== false && "Hook title", o.progressBar && "Progress bar", o.loopEnd ? "Loop ending" : o.fadeOut !== false && "Fade out", o.burnCaptions === false && "No captions"].filter(Boolean).join(" · ") || "None"],
  ];
  if (o.captionLang) rows.push(["Captions in", languages?.[o.captionLang] || o.captionLang]);
  if (o.instruction) rows.push(["AI brief", `“${o.instruction}”`]);
  return (
    <div className="card p-5">
      <h3 className="text-sm font-bold">Job settings</h3>
      <dl className="mt-3 space-y-2.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="shrink-0 text-ink-400">{k}</dt>
            <dd className="text-right font-medium text-ink-700">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// "Get more clips": add N new clips to a finished project. Finished clips are
// kept; only the new ones are found and rendered.
const MORE_MAX = 100;
function MorePanel({ project, have, onDone }) {
  const room = Math.max(0, MORE_MAX - have);
  const presets = [5, 10, 20].filter((k) => k <= room);
  const [add, setAdd] = useState(presets[1] || presets[0] || room);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      await api.more(project.id, have + add);
      onDone();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <div className="card mb-6 animate-fade-up p-5">
      <h3 className="font-bold">Get more clips</h3>
      <p className="mt-1 text-sm text-ink-500">
        You have {have}. Your finished clips stay as they are; only the new ones are found and rendered, with the same style.
      </p>
      {room === 0 ? (
        <p className="mt-3 text-sm text-ink-500">This project has the most clips one project can hold ({MORE_MAX}).</p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-bold text-ink-500">Add</span>
            {presets.map((k) => (
              <button key={k} type="button" onClick={() => setAdd(k)} className={`chip ${add === k ? "chip-on" : "chip-off"}`}>+{k}</button>
            ))}
            <label className="chip chip-off inline-flex items-center gap-1.5">
              <span className="text-xs">Custom</span>
              <input type="number" min={1} max={room} value={add}
                onChange={(e) => setAdd(Math.max(1, Math.min(room, parseInt(e.target.value, 10) || 1)))}
                className="w-14 bg-transparent text-right font-semibold tabular-nums focus:outline-none" aria-label="How many more clips" />
            </label>
          </div>
          <p className="mt-2 text-xs text-ink-400">
            {have + add} clips in total. The best moments were picked first, so later ones may score a little lower.
          </p>
          {error && <p className="mt-3 rounded-xl border border-magenta/30 bg-magenta-100 px-3 py-2 text-sm text-magenta">{error}</p>}
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={go} disabled={busy} className="btn-primary px-5 py-2.5 text-sm">
              {busy ? <Spinner width="16" height="16" /> : <PlusIcon width="16" height="16" />} Make {add} more
            </button>
            <button type="button" onClick={onDone} className="btn-ghost">Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}

function RestylePanel({ project, onDone, workspace }) {
  const o = project.options || {};
  const [aspect, setAspect] = useState(o.aspect || "9:16");
  const [captionStyle, setCaptionStyle] = useState(o.captionStyle || "bold_center");
  const [reframe, setReframe] = useState(o.reframe || "auto");
  const [progressBar, setProgressBar] = useState(!!o.progressBar);
  const [hookTitle, setHookTitle] = useState(o.hookTitle !== false);
  const [fadeOut, setFadeOut] = useState(o.fadeOut !== false && !o.loopEnd);
  const [loopEnd, setLoopEnd] = useState(!!o.loopEnd);
  const [trimSilence, setTrimSilence] = useState(o.trimSilence !== false);
  const [denoise, setDenoise] = useState(!!o.denoise);
  const [mirror, setMirror] = useState(!!o.mirror);
  const [captionLang, setCaptionLang] = useState(o.captionLang || "");
  const [sfx, setSfx] = useState(o.sfx || "off");
  const [burnCaptions, setBurnCaptions] = useState(o.burnCaptions !== false);
  const [capPlace, setCapPlace] = useState({ y: o.captionY ?? null, animation: o.captionAnimation ?? null });
  const [captionSize, setCaptionSize] = useState(o.captionSize || "m");
  const [hoverStyle, setHoverStyle] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const changed = aspect !== o.aspect || captionStyle !== o.captionStyle || reframe !== (o.reframe || "auto")
    || progressBar !== !!o.progressBar || hookTitle !== (o.hookTitle !== false) || fadeOut !== (o.fadeOut !== false && !o.loopEnd) || loopEnd !== !!o.loopEnd
    || trimSilence !== (o.trimSilence !== false) || denoise !== !!o.denoise || mirror !== !!o.mirror || captionLang !== (o.captionLang || "")
    || sfx !== (o.sfx || "off") || burnCaptions !== (o.burnCaptions !== false)
    || capPlace.y !== (o.captionY ?? null) || capPlace.animation !== (o.captionAnimation ?? null) || captionSize !== (o.captionSize || "m");

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await api.rerender(project.id, { aspect, captionStyle, reframe, progressBar, hookTitle, fadeOut, loopEnd, trimSilence, denoise, mirror, captionLang: captionLang || null, sfx, burnCaptions, captionY: capPlace.y, captionAnimation: capPlace.animation, captionSize });
      onDone();
      // The progress card is at the top of the page: take the user there so the
      // re-render is visibly happening (the panel itself closes).
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const chips = (items, value, set) => items.map(([id, label]) => (
    <button key={id} onClick={() => set(id)} className={`chip ${value === id ? "chip-on" : "chip-off"}`}>{label}</button>
  ));

  return (
    <div className="card mb-6 animate-fade-up p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <LayersIcon width="18" height="18" className="text-clay" />
        <h3 className="font-bold">Restyle every clip</h3>
        <span className="text-xs text-ink-400">Re-renders in seconds. No re-transcribing.</span>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <div><p className="label">Aspect</p><div className="flex flex-wrap gap-2">{chips(ASPECTS.map((a) => [a, a === "original" ? "Original" : a]), aspect, setAspect)}</div></div>
        <div><p className="label">Captions</p><div className="flex flex-wrap gap-2" onMouseLeave={() => setHoverStyle(null)}>
          {STYLES.map(([id, label]) => (
            <button key={id} onClick={() => setCaptionStyle(id)} onMouseEnter={() => setHoverStyle(id)} title={STYLE_LOOKS[id]?.desc}
              className={`chip ${captionStyle === id ? "chip-on" : "chip-off"}`}>{label}</button>
          ))}
        </div>
        <p className="label mt-3">Caption size</p><div className="flex flex-wrap gap-2">{chips(CAPTION_SIZES.map(([k, l]) => [k, l]), captionSize, setCaptionSize)}</div></div>
        <div><p className="label">Framing</p><div className="flex flex-wrap gap-2">{chips(FRAMING, reframe, setReframe)}</div></div>
        <div>
          <p className="label">Effects</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setHookTitle((v) => !v)} className={`chip ${hookTitle ? "chip-on" : "chip-off"}`} title={EFFECT_HINTS.hook}>Hook title</button>
            <button onClick={() => setProgressBar((v) => !v)} className={`chip ${progressBar ? "chip-on" : "chip-off"}`} title={EFFECT_HINTS.progress}>Progress bar</button>
            <button onClick={() => { setFadeOut((v) => !v); setLoopEnd(false); }} className={`chip ${fadeOut ? "chip-on" : "chip-off"}`} title={EFFECT_HINTS.fade}>Fade out</button>
            <button onClick={() => { setLoopEnd((v) => !v); setFadeOut(false); }} className={`chip ${loopEnd ? "chip-on" : "chip-off"}`} title="The last moment blends into the first frame so replays feel seamless">Loop ending</button>
            <button onClick={() => setTrimSilence((v) => !v)} className={`chip ${trimSilence ? "chip-on" : "chip-off"}`} title={EFFECT_HINTS.trim}>Trim dead air</button>
            <button onClick={() => setDenoise((v) => !v)} className={`chip ${denoise ? "chip-on" : "chip-off"}`} title={EFFECT_HINTS.noise}>Reduce noise</button>
            <button onClick={() => setMirror((v) => !v)} className={`chip ${mirror ? "chip-on" : "chip-off"}`} title="Flip the picture left to right; text stays readable">Mirror</button>
            <button onClick={() => setBurnCaptions((v) => !v)} className={`chip ${burnCaptions ? "chip-on" : "chip-off"}`} title={EFFECT_HINTS.captions}>Captions</button>
          </div>
        </div>
      </div>
      <div className="mt-5"><CaptionPlacement value={capPlace} onChange={setCapPlace} styleId={captionStyle} previewStyle={hoverStyle} captions={burnCaptions} /></div>
      <div className="mt-5">
        <p className="label">Sound effects</p>
        <div className="flex flex-wrap gap-2">{chips([["off", "Off"], ["subtle", "Subtle"], ["punchy", "Punchy"]], sfx, (k) => { setSfx(k); if (k !== "off") playPreview(k); })}
          <span className="self-center text-xs text-ink-400">Choosing one plays a sample.</span></div>
      </div>
      <div className="mt-5 max-w-sm">
        <p className="label">Caption language {workspace && !workspace.llm && <span className="normal-case tracking-normal text-ink-400">(currently unavailable)</span>}</p>
        <LanguageSelect value={captionLang} onChange={setCaptionLang} languages={workspace?.languages} disabled={workspace && !workspace.llm} />
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
        {error && <p role="alert" className="mr-auto w-full rounded-xl border border-magenta/30 bg-magenta-100 px-4 py-3 text-sm font-semibold text-magenta sm:w-auto">{error}</p>}
        <button onClick={onDone} className="btn-ghost">Close</button>
        <button onClick={go} disabled={!changed || busy} className="btn-primary px-5 py-2.5 text-sm">
          {busy ? <Spinner width="16" height="16" /> : <RefreshIcon width="16" height="16" />} Re-render clips
        </button>
      </div>
    </div>
  );
}

// clipId -> [{ platform, state: "posted" | "scheduled" | "posting", url }], one per platform.
const LIVE_STATES = { published: "posted", scheduled_remote: "scheduled", scheduled: "scheduled", queued: "posting", uploading: "posting", processing: "posting", retrying: "posting" };
const STATE_RANK = { posted: 3, scheduled: 2, posting: 1 };
function postedByClip(jobs) {
  const out = {};
  for (const j of jobs || []) {
    const state = LIVE_STATES[j.status];
    if (!state || !j.clipId) continue;
    const list = (out[j.clipId] ||= []);
    const cur = list.find((x) => x.platform === j.platform);
    if (!cur) list.push({ platform: j.platform, state, url: j.result?.url || null });
    else if (STATE_RANK[state] > STATE_RANK[cur.state]) Object.assign(cur, { state, url: j.result?.url || cur.url });
  }
  return out;
}

function ClipGrid({ clips, onOpen, posted = {} }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {clips.map((c, i) => <ClipCard key={c.id} clip={c} index={i} onOpen={onOpen} posted={posted[c.id]} />)}
    </div>
  );
}

function GuestBanner({ hours = 24 }) {
  return (
    <div className="mb-6 flex animate-fade-up flex-col gap-4 overflow-hidden rounded-2xl bg-night p-5 text-cream-50 shadow-lift sm:flex-row sm:items-center sm:p-6">
      <div className="min-w-0 flex-1">
        <p className="font-display text-lg font-bold">You're trying RinDrow as a guest</p>
        <p className="mt-1 text-sm text-cream-100/70">
          Preview everything free. Create a free account to <b className="text-cream-50">download</b>, <b className="text-cream-50">publish</b> and keep your clips. Guest videos are deleted after {hours} hours.
        </p>
      </div>
      <button onClick={() => requireAccount("Create a free account to keep your clips").catch(() => {})} className="btn-accent shrink-0 px-6 py-3 text-sm">
        Keep my clips, it's free
      </button>
    </div>
  );
}

// Movie recap -> numbered Shorts: a new "split into parts" project made from the finished recap.
const SHORT_LENGTHS = [[60, "1 min"], [90, "1:30"], [180, "3 min"]];
const FAIR_PARTS = [
  ["narration", "Your narration", "How much of the runtime is your own voice."],
  ["short excerpts", "Short excerpts", "Film shots kept short, cut to the commentary."],
  ["little original sound", "Little original sound", "The film's own audio stays under your voice."],
  ["small share of the film", "Small share of the film", "How little of the whole film is used."],
  ["no long stretches", "No long stretches", "No long uninterrupted runs of the film."],
];
const mmss = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round((s || 0) % 60)).padStart(2, "0")}`;

// What a recap did with the film, measured from our own edit, with a dispute draft ready to paste.
function FairUsePanel({ project }) {
  const [r, setR] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    api.fairUse(project.id).then((x) => live && setR(x)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [project.id]);
  // "Fair use report" link in a clip's Publish tab: open the details and bring them into view.
  useEffect(() => {
    const show = () => { setOpen(true); setTimeout(() => document.getElementById("fair-use")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); };
    window.addEventListener("rf-open-fair-use", show);
    return () => window.removeEventListener("rf-open-fair-use", show);
  }, []);
  if (err) return null;
  if (!r) return null;
  const tone = r.label === "Strong" ? "text-pine-600 bg-pine-100" : r.label === "Moderate" ? "text-[#9a5a00] bg-honey/15" : "text-magenta bg-magenta-100/60";
  const bar = r.label === "Strong" ? "bg-pine-500" : r.label === "Moderate" ? "bg-honey" : "bg-magenta";
  const st = r.stats || {};
  const copy = async () => {
    try { await navigator.clipboard.writeText(r.dispute); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };
  return (
    <div id="fair-use" className="card mb-6 scroll-mt-24 animate-fade-up p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-4">
        <div className={`grid h-16 w-16 shrink-0 place-items-center rounded-2xl ${tone}`}>
          <div className="text-center leading-none"><span className="font-display text-2xl font-bold">{r.score}</span><span className="block text-[10px] font-bold uppercase tracking-wide">/ 100</span></div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <GaugeIcon width="16" height="16" className="text-ink-400" />
            <h3 className="font-bold">How much is yours</h3>
            <span className={`badge border-transparent ${tone}`}>{r.label}</span>
            {st.commentary && <span className="badge border-transparent bg-pine-100 text-pine">Commentary style</span>}
          </div>
          <p className="mt-1 text-sm font-semibold text-ink-600">
            This doesn't prevent Content ID claims. Film and TV owners usually claim recaps of their content.
          </p>
          <p className="mt-1 text-sm text-ink-500">
            Film is on screen for {Math.round((st.film_on_screen ?? 1) * 100)}% of the video.{" "}
            Your voice covers {Math.round((st.narration_share || 0) * 100)}% of the recap, the film appears in {st.excerpts} short excerpts
            (about {Number(st.avg_excerpt_s || 0).toFixed(1)} s each) and {Math.round((st.film_share || 0) * 100)}% of the film is used.
          </p>
        </div>
        <button onClick={() => setOpen((v) => !v)} className={`btn-ghost ${open ? "border-clay text-clay-600" : ""}`}>
          {open ? "Hide details" : "See details and dispute text"}
        </button>
      </div>
      {open && (
        <div className="mt-6 grid animate-fade-up gap-6 lg:grid-cols-2">
          <div>
            <p className="label">What the score is made of</p>
            <ul className="space-y-3">
              {FAIR_PARTS.map(([k, label, hint]) => {
                const v = r.parts?.[k] ?? 0;
                return (
                  <li key={k} title={hint}>
                    <div className="flex items-center justify-between text-sm"><span className="font-semibold text-ink">{label}</span><span className="text-ink-400">{Math.round(v * 100)}%</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-cream-100"><div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.max(3, v * 100)}%` }} /></div>
                  </li>
                );
              })}
            </ul>
            <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-400">Narration</dt><dd className="text-right font-semibold">{mmss(st.narration_s)} of {mmss(st.runtime_s)}</dd>
              <dt className="text-ink-400">Words written for it</dt><dd className="text-right font-semibold">{st.words}</dd>
              <dt className="text-ink-400">Longest film excerpt</dt><dd className="text-right font-semibold">{Number(st.max_excerpt_s || 0).toFixed(1)} s</dd>
              <dt className="text-ink-400">Longest stretch without a cut away</dt><dd className="text-right font-semibold">{Math.round(st.longest_run_s || 0)} s</dd>
              <dt className="text-ink-400">Quoted lines with original sound</dt><dd className="text-right font-semibold">{st.quotes} ({Math.round(st.quote_s || 0)} s)</dd>
              <dt className="text-ink-400">Film used</dt><dd className="text-right font-semibold">{mmss(st.film_used_s)} of {mmss(st.film_length_s)}</dd>
            </dl>
            {r.advice?.length > 0 && (
              <div className="mt-5 rounded-xl bg-cream-50 p-4">
                <p className="text-sm font-semibold text-ink">To make the next one stronger</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink-500">{r.advice.map((a) => <li key={a}>{a}</li>)}</ul>
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="label mb-0">If you get a claim: dispute text</p>
              <button onClick={copy} className="btn-ghost px-3 py-1.5 text-xs">{copied ? <><CheckIcon width="13" height="13" /> Copied</> : <><CopyIcon width="13" height="13" /> Copy</>}</button>
            </div>
            <textarea readOnly value={r.dispute} rows={12} className="input mt-2 w-full resize-y font-mono text-xs leading-relaxed" />
            <p className="mt-2 text-xs text-ink-400">
              Built from what this recap actually does, so every number in it is true. Read it, make it your own, and only dispute when you believe the use is fair.
              On YouTube: Studio, Content, Restrictions, then "Dispute".{" "}
              <a href="https://support.google.com/youtube/answer/2797454" target="_blank" rel="noreferrer" className="font-semibold text-clay-600 hover:underline">How disputes work</a>
            </p>
            <p className="mt-3 rounded-xl bg-cream-50 px-3 py-2.5 text-xs text-ink-500">
              <InfoIcon width="13" height="13" className="mr-1 inline -translate-y-px text-ink-400" />
              The score shows how much of the video is your own work. It doesn't predict claims: matching systems like Content ID find the footage whatever the score. It isn't legal advice. Only dispute when you believe the use is fair; a rejected dispute can turn into a copyright strike.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

const CADENCE = [[12, "Twice a day"], [24, "Every day"], [48, "Every 2 days"], [168, "Every week"]];
const pad2 = (n) => String(n).padStart(2, "0");
const localInput = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const fmtWhen = (t) => new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Series calendar: every part scheduled at a steady pace, each post pointing to the next.
function SeriesPanel({ project, onDone }) {
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(18, 0, 0, 0);
  const [accts, setAccts] = useState(null);
  const [picked, setPicked] = useState({});
  const [start, setStart] = useState(localInput(tomorrow));
  const [every, setEvery] = useState(24);
  const [baseTitle, setBaseTitle] = useState((project.source?.title || "").slice(0, 80));
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [ytPrivacy, setYtPrivacy] = useState("public");
  const [plan, setPlan] = useState(null);
  const [state, setState] = useState({ busy: false, error: null, done: null });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    api.accounts().then((d) => {
      const ok = (d.accounts || []).filter((a) => a.status === "ok");
      setAccts(ok);
      if (ok.length === 1) setPicked({ [ok[0].id]: true });
    }).catch(() => setAccts([]));
  }, []);

  const body = useMemo(() => ({
    projectId: project.id, start: new Date(start).toISOString(), everyHours: every, baseTitle, description,
    hashtags: tags.split(/[\s,]+/).filter(Boolean), timeZone: tz,
  }), [project.id, start, every, baseTitle, description, tags, tz]);

  useEffect(() => {
    const t = setTimeout(() => {
      api.seriesPreview(body).then((p) => { setPlan(p); setState((s) => ({ ...s, error: null })); })
        .catch((e) => { setPlan(null); setState((s) => ({ ...s, error: e.message })); });
    }, 300);
    return () => clearTimeout(t);
  }, [body]);

  const chosen = (accts || []).filter((a) => picked[a.id]);
  const schedule = async (anyway = false) => {
    setState({ busy: true, error: null, done: null });
    try {
      const r = await api.scheduleSeries({ ...body, accountIds: chosen.map((a) => a.id), privacy: { youtube: ytPrivacy }, tiktokMode: "draft", ...(anyway ? { allowDuplicate: true } : {}) });
      setState({ busy: false, error: null, done: r });
    } catch (e) {
      setState({ busy: false, error: e.message, done: null, similar: e.code === "similar" });
    }
  };

  if (state.done) {
    const last = plan?.[plan.length - 1];
    return (
      <div className="card mb-6 animate-fade-up p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-pine-100 text-pine"><CheckIcon width="20" height="20" /></span>
          <div className="min-w-0 flex-1">
            <h3 className="font-bold">Series scheduled</h3>
            <p className="text-sm text-ink-500">{plan?.length} parts on {chosen.length} channel{chosen.length === 1 ? "" : "s"}{last ? `, the last one ${fmtWhen(last.scheduleAt)}` : ""}. Follow it on Publishing.</p>
          </div>
          <a href="#/publishing" className="btn-primary px-5 py-2.5 text-sm">Open Publishing <ArrowRight width="15" height="15" /></a>
          <button onClick={onDone} className="btn-ghost px-4 py-2.5 text-sm">Close</button>
        </div>
      </div>
    );
  }

  return (
    <div className="card mb-6 animate-fade-up p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CalendarIcon width="18" height="18" className="text-clay" />
        <h3 className="font-bold">Schedule the series</h3>
        <span className="text-xs text-ink-400">One part at a time, at a steady pace. Each post tells viewers when the next part drops.</span>
      </div>
      {accts && !accts.length ? (
        <div className="mt-5 rounded-xl bg-cream-50 p-4 text-sm text-ink-600">
          Connect a channel first. <a href="#/accounts" className="font-semibold text-clay-600 hover:underline">Connect YouTube or TikTok</a>
        </div>
      ) : (
        <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid content-start gap-4">
            <div>
              <p className="label">Channels</p>
              <div className="flex flex-wrap gap-2">
                {!accts && <Spinner width="16" height="16" />}
                {(accts || []).map((a) => (
                  <button key={a.id} onClick={() => setPicked((p) => ({ ...p, [a.id]: !p[a.id] }))} className={`chip ${picked[a.id] ? "chip-on" : "chip-off"}`}>
                    <PlatformIcon platform={a.platform} size={16} /> {a.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="ser-start">Part 1 goes out</label>
                <input id="ser-start" type="datetime-local" className="input w-full" value={start} onChange={(e) => setStart(e.target.value)} /></div>
              <div><p className="label">Then</p><div className="flex flex-wrap gap-2">
                {CADENCE.map(([h, l]) => <button key={h} onClick={() => setEvery(h)} className={`chip ${every === h ? "chip-on" : "chip-off"}`}>{l}</button>)}
              </div></div>
            </div>
            <div><label className="label" htmlFor="ser-title">Series title</label>
              <input id="ser-title" className="input w-full" maxLength={80} value={baseTitle} onChange={(e) => setBaseTitle(e.target.value)} placeholder="e.g. The Heist, explained" />
              <p className="mt-1 text-xs text-ink-400">Each post is titled "{baseTitle || "Series title"} | Part 1 of {plan?.length || "N"}".</p></div>
            <div><label className="label" htmlFor="ser-desc">Description (optional)</label>
              <textarea id="ser-desc" rows={3} className="input w-full resize-y" maxLength={1200} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="A line about the series. The part number and when the next part drops are added for you." /></div>
            <div><label className="label" htmlFor="ser-tags">Hashtags</label>
              <input id="ser-tags" className="input w-full" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#recap #movies" /></div>
            {chosen.some((a) => a.platform === "youtube") && (
              <div><p className="label">On YouTube, each part becomes</p><div className="flex flex-wrap gap-2">
                {[["public", "Public"], ["unlisted", "Unlisted"]].map(([k, l]) => <button key={k} onClick={() => setYtPrivacy(k)} className={`chip ${ytPrivacy === k ? "chip-on" : "chip-off"}`}>{l}</button>)}
              </div><p className="mt-1 text-xs text-ink-400">Uploaded privately a few hours early; YouTube makes it {ytPrivacy} at the time, so any claim shows up first.</p></div>
            )}
            {chosen.some((a) => a.platform === "tiktok") && <p className="text-xs text-ink-400">TikTok parts land in your TikTok drafts at their time, ready to post with a sound.</p>}
          </div>
          <div>
            <p className="label">Calendar</p>
            <ol className="max-h-80 space-y-1.5 overflow-auto rounded-xl bg-cream-50 p-3">
              {(plan || []).map((s) => (
                <li key={s.clipId} className="flex items-center gap-3 rounded-lg bg-paper px-3 py-2 text-sm">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-clay-100 text-xs font-bold text-clay-600">{s.part}</span>
                  <span className="min-w-0 flex-1 truncate" title={s.title}>{s.title}</span>
                  <span className="shrink-0 text-xs text-ink-400">{fmtWhen(s.scheduleAt)}</span>
                </li>
              ))}
              {!plan && !state.error && <li className="grid place-items-center py-6 text-clay"><Spinner width="18" height="18" /></li>}
            </ol>
            {state.error && <p className="mt-2 text-sm text-clay-600">{state.error}</p>}
            {state.similar && <button onClick={() => schedule(true)} disabled={state.busy} className="mt-2 text-xs font-semibold text-clay-600 hover:underline">Schedule anyway</button>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button disabled={state.busy || !plan || !chosen.length} onClick={() => schedule()} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-60">
                {state.busy ? <Spinner width="15" height="15" /> : <CalendarIcon width="15" height="15" />} Schedule {plan?.length || ""} parts
              </button>
              <button onClick={onDone} className="btn-ghost px-4 py-2.5 text-sm">Cancel</button>
              {!chosen.length && accts?.length > 0 && <span className="text-xs text-ink-400">Pick a channel.</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// RinDrow doesn't keep videos: say when they go, and what's left after.
function StorageNote({ storage }) {
  if (!storage) return null;
  const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  let text;
  if (storage.mediaGone) text = "These videos were deleted to keep storage lean. Titles, captions and transcripts are still here; make the project again to get the videos back.";
  else if (storage.sourceGone) text = `The original video was cleared, so Restyle and More clips are off. ${storage.mediaUntil ? `Your clips stay downloadable until ${day(storage.mediaUntil)}.` : "Your clips are kept until you delete them."}`;
  else if (storage.mediaUntil) text = `RinDrow keeps videos for a few days: download what you want to keep by ${day(storage.mediaUntil)}. Restyle and More clips work until ${day(storage.sourceUntil)}.`;
  if (!text) return null;
  return (
    <p className="mb-5 flex items-start gap-2 rounded-xl bg-cream-50 px-3.5 py-2.5 text-xs text-ink-500">
      <ClockIcon width="14" height="14" className="mt-px shrink-0 text-ink-400" /> {text}
    </p>
  );
}

// Language versions: the same recap translated and voiced in another language, as its
// own project so it can post to a channel for that audience.
const DUB_LANGUAGES = {
  English: [["am_michael", "Michael: calm, US male"], ["bm_george", "George: storyteller, UK male"], ["af_heart", "Heart: warm, US female"]],
  Spanish: [["em_alex", "Alex: male"], ["ef_dora", "Dora: female"]],
  French: [["ff_siwis", "Siwis: female"]],
  Portuguese: [["pm_alex", "Alex: Brazilian male"], ["pf_dora", "Dora: Brazilian female"]],
  Hindi: [["hm_omega", "Omega: male"], ["hf_alpha", "Alpha: female"]],
  Italian: [["im_nicola", "Nicola: male"], ["if_sara", "Sara: female"]],
  Chinese: [["zm_yunxi", "Yunxi: Mandarin male"], ["zf_xiaoxiao", "Xiaoxiao: Mandarin female"]],
};
function LanguagesPanel({ project, onDone }) {
  const own = project.options?.recapLanguage || "English";
  const made = project.languageVersions || [];
  const choices = Object.keys(DUB_LANGUAGES).filter((l) => l !== own);
  const [language, setLanguage] = useState(choices.find((l) => !made.some((m) => m.language === l)) || choices[0]);
  const [voice, setVoice] = useState(DUB_LANGUAGES[language][0][0]);
  const [elVoices, setElVoices] = useState([]);
  const [state, setState] = useState({ busy: false, error: null });
  useEffect(() => { authApi.voices().then((r) => setElVoices(r.voices || [])).catch(() => {}); }, []);
  const pick = (l) => { setLanguage(l); setVoice(DUB_LANGUAGES[l][0][0]); setState({ busy: false, error: null }); };
  const existing = made.find((m) => m.language === language && m.status !== "error");
  const make = async () => {
    setState({ busy: true, error: null });
    try {
      const r = await api.dub(project.id, language, voice);
      onDone();
      navigate(`/p/${r.id}`);
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };
  return (
    <div className="card mb-6 animate-fade-up p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CaptionsIcon width="18" height="18" className="text-clay" />
        <h3 className="font-bold">Make this recap in another language</h3>
        <span className="text-xs text-ink-400">The same story and film moments, translated and read by a narrator for that language, with captions to match. Post it to a channel for that audience.</span>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div><p className="label">Language</p><div className="flex flex-wrap gap-2">
          {choices.map((l) => (
            <button key={l} onClick={() => pick(l)} className={`chip ${language === l ? "chip-on" : "chip-off"}`}>
              {l}{made.some((m) => m.language === l && m.status !== "error") ? " (made)" : ""}
            </button>
          ))}
        </div></div>
        <div><p className="label">Narrator</p>
          <div className="flex flex-wrap items-center gap-2">
            <select value={voice} onChange={(e) => setVoice(e.target.value)} className="input w-full sm:w-auto">
              <optgroup label="RinDrow narrators (free)">
                {DUB_LANGUAGES[language].map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </optgroup>
              {elVoices.length > 0 && <optgroup label="Your ElevenLabs voices (speak every language)">
                {elVoices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.detail ? `: ${v.detail}` : ""}</option>)}
              </optgroup>}
            </select>
            <VoicePreview voice={voice} voices={elVoices} />
          </div>
        </div>
      </div>
      {made.length > 0 && (
        <p className="mt-4 text-sm text-ink-500">
          Versions so far:{" "}
          {made.map((m, i) => (
            <span key={m.id}>{i > 0 && ", "}<a href={`#/p/${m.id}`} className="font-semibold text-clay-600 hover:underline">{m.language}</a>{m.status !== "done" ? ` (${m.status === "error" ? "failed" : "working"})` : ""}</span>
          ))}
        </p>
      )}
      <p className="mt-4 text-xs text-ink-400">Uses one AI call to translate the script, and processing credits for the video's length, like any recap.</p>
      {state.error && <p className="mt-3 text-sm text-magenta">{state.error}</p>}
      <div className="mt-4 flex gap-2">
        {existing
          ? <a href={`#/p/${existing.id}`} className="btn-primary px-5 py-2.5 text-sm">Open the {language} version <ArrowRight width="16" height="16" /></a>
          : <button className="btn-primary px-5 py-2.5 text-sm" onClick={make} disabled={state.busy}>{state.busy && <Spinner width="16" height="16" />} Make the {language} version</button>}
        <button className="btn-ghost text-sm" onClick={onDone}>Close</button>
      </div>
    </div>
  );
}

function ShortsPanel({ project, onDone }) {
  const clip = (project.clips || [])[0];
  const [len, setLen] = useState(90);
  const [captionStyle, setCaptionStyle] = useState("bold_center");
  const [captionSize, setCaptionSize] = useState("m");
  const [state, setState] = useState({ busy: false, error: null });
  const total = clip ? Math.max(0, (clip.end || 0) - (clip.start || 0)) : 0;
  const n = total ? Math.max(1, Math.round(total / len)) : null;
  const prepare = async () => {
    setState({ busy: true, error: null });
    try {
      await api.rerender(project.id, {});
      onDone();
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };
  const make = async () => {
    setState({ busy: true, error: null });
    try {
      const r = await createProject({
        idempotencyKey: newIdempotencyKey(),
        options: { fromClip: `${project.id}/${clip.id}`, mode: "parts", partLen: len, partLabel: false, aspect: "9:16",
          captionStyle, captionSize, reframe: "auto", model: "base", durationSec: Math.round(total) },
      });
      onDone();
      navigate(`/p/${r.id}`);
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };
  if (!clip) return null;
  return (
    <div className="card mb-6 animate-fade-up p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <FilmIcon width="18" height="18" className="text-clay" />
        <h3 className="font-bold">Make Shorts from this recap</h3>
        <span className="text-xs text-ink-400">Vertical parts with captions, each opening on its own hook, ready for TikTok, Reels and Shorts. Schedule them as a series afterwards.</span>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div><p className="label">Length of each part</p><div className="flex flex-wrap gap-2">
          {SHORT_LENGTHS.map(([s, label]) => <button key={s} onClick={() => setLen(s)} className={`chip ${len === s ? "chip-on" : "chip-off"}`}>{label}</button>)}
        </div>{n && <p className="mt-1.5 text-xs text-ink-400">About {n} part{n === 1 ? "" : "s"}.</p>}</div>
        <div><p className="label">Captions</p><div className="flex flex-wrap gap-2">
          {STYLES.map(([id, label]) => <button key={id} onClick={() => setCaptionStyle(id)} title={STYLE_LOOKS[id]?.desc} className={`chip ${captionStyle === id ? "chip-on" : "chip-off"}`}>{label}</button>)}
        </div>
        <p className="label mt-3">Caption size</p><div className="flex flex-wrap gap-2">
          {CAPTION_SIZES.map(([id, label]) => <button key={id} onClick={() => setCaptionSize(id)} className={`chip ${captionSize === id ? "chip-on" : "chip-off"}`}>{label}</button>)}
        </div></div>
      </div>
      <p className="mt-4 text-xs text-ink-400">This starts a new project and uses processing credits for the recap's length, like any video.</p>
      {!project.shortsReady && (
        <div className="mt-4 rounded-xl bg-honey/15 px-4 py-3 text-sm text-ink-600">
          <p className="flex items-start gap-2"><InfoIcon width="16" height="16" className="mt-0.5 shrink-0 text-honey" />
            <span>This recap has its captions burned in. Cut into Shorts, they'd show cut off at the sides under the Shorts' own captions.
              Prepare it once and RinDrow makes a copy without captions to cut from. It takes a few minutes and uses no credits.</span></p>
          <button type="button" className="btn-primary mt-3 px-4 py-2 text-sm" onClick={prepare} disabled={state.busy}>
            {state.busy && <Spinner width="15" height="15" />} Prepare it for Shorts
          </button>
        </div>
      )}
      {state.error && <p className="mt-3 text-sm text-magenta">{state.error}</p>}
      <div className="mt-4 flex gap-2">
        <button className="btn-primary px-5 py-2.5 text-sm" onClick={make} disabled={state.busy}>{state.busy && <Spinner width="16" height="16" />} Make the Shorts</button>
        <button className="btn-ghost" onClick={onDone} disabled={state.busy}>Cancel</button>
      </div>
    </div>
  );
}

export default function ProjectView({ projectId }) {
  const { isGuest, workspace, isAdmin } = useAuth();
  const [project, setProject] = useState(null);
  const [missing, setMissing] = useState(false);
  const [openClip, setOpenClip] = useState(null);
  const [restyle, setRestyle] = useState(false);
  const [langs, setLangs] = useState(false);
  const [shorts, setShorts] = useState(false);
  const [studio, setStudio] = useState(false);
  const [series, setSeries] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);

  const load = useCallback(() => {
    api.project(projectId).then(setProject).catch((e) => e.status === 404 && setMissing(true));
  }, [projectId]);
  useEffect(load, [load]);

  // Where each clip has been posted (badges on the clip cards).
  const [pubJobs, setPubJobs] = useState([]);
  const loadPublished = useCallback(() => {
    if (isGuest) return;
    api.publishJobs(projectId).then((d) => setPubJobs(Array.isArray(d) ? d : d?.jobs || [])).catch(() => {});
  }, [projectId, isGuest]);
  useEffect(loadPublished, [loadPublished]);
  const posted = useMemo(() => postedByClip(pubJobs), [pubJobs]);

  const live = useLiveEvents({
    detail: (p) => p.id === projectId && setProject(p),
    removed: ({ id }) => id === projectId && navigate("/projects"),
    publish: (j) => j.projectId === projectId && setPubJobs((list) => [j, ...list.filter((x) => x.id !== j.id)]),
  }, { project: projectId, onOpen: loadPublished });

  const working = project && (project.status === "queued" || project.status === "running");
  const now = useNow(working);

  // Fallback polling only when the live stream is down and work is in progress.
  useEffect(() => {
    if (live || !working) return undefined;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [live, working, load]);

  async function act(name, fn) {
    setBusy(name);
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(null);
    }
  }

  if (missing) {
    return (
      <div className="wrap py-20">
        <div className="card mx-auto max-w-lg p-10 text-center">
          <h2 className="text-xl font-bold">Project not found</h2>
          <p className="mt-2 text-sm text-ink-500">It may have been deleted.</p>
          <a href="#/" className="btn-primary mt-6"><PlusIcon width="18" height="18" /> New project</a>
        </div>
      </div>
    );
  }
  if (!project) {
    return <div className="grid place-items-center py-40 text-clay"><Spinner width="30" height="30" /></div>;
  }

  const clips = project.clips || [];
  const currentClip = openClip ? clips.find((c) => c.id === openClip.id) || openClip : null;
  const clipIndex = currentClip ? clips.findIndex((c) => c.id === currentClip.id) : -1;
  const elapsed = project.startedAt ? ((project.finishedAt || now) - project.startedAt) / 1000 : null;
  const isUrl = project.source?.kind === "url";
  const partsMode = project.options?.mode === "parts";
  const recapMode = project.options?.mode === "recap";
  const srcGone = !!project.storage?.sourceGone;
  const mediaGone = !!project.storage?.mediaGone;
  const downloadAll = async () => {
    try {
      await requireAccount("Create a free account to download your clips");
    } catch {
      return;
    }
    clips.forEach((c, i) => setTimeout(() => {
      const a = document.createElement("a");
      a.href = withToken(c.downloadUrl);
      a.click();
    }, i * 400));
  };

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      {/* ------------------------------------------------ header */}
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <span className="hidden h-14 w-14 shrink-0 place-items-center rounded-2xl bg-clay text-white shadow-clay sm:grid">
            <FilmIcon width="24" height="24" />
          </span>
          <div className="min-w-0">
            <h1 className="line-clamp-2 font-display text-xl font-bold leading-snug tracking-tight sm:text-2xl" title={project.source?.name}>
              {sourceTitle(project)}
            </h1>
            {!project.source?.dubOf && (
              <NicheNote text={`${project.source?.title || project.options?.story?.topic || ""}${project.options?.mode === "recap" ? " movie film series recap review" : ""}`} dismissKey={project.id} className="mt-2 w-fit max-w-xl" />
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-500">
              <StatusPill status={project.retryAt ? "waiting" : project.status} />
              {working && !live && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-400"><Spinner width="12" height="12" /> Reconnecting…</span>}
              {isUrl && (
                <a href={project.source.name} target="_blank" rel="noreferrer" className="inline-flex max-w-[16rem] items-center gap-1 truncate hover:text-clay sm:max-w-sm">
                  <LinkIcon width="13" height="13" className="shrink-0" /> <span className="truncate">{project.source.name.replace(/^https?:\/\/(www\.)?/, "")}</span>
                </a>
              )}
              <span>{project.options?.aspect}</span>
              <span>Created {timeAgo(project.createdAt)}</span>
              {elapsed != null && <span className="inline-flex items-center gap-1"><ClockIcon width="12" height="12" /> {working ? "Running" : "Took"} {fmtSecs(elapsed)}</span>}
              {project.llmUsed && <span className="badge border-clay/30 bg-clay-100 text-clay-600"><CpuIcon width="11" height="11" /> AI-ranked</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {working && (
            <ConfirmAction
              title="Stop processing?"
              body="You can pick up where it left off with Try again. Finished steps are kept."
              confirmLabel="Stop"
              cancelLabel="Keep going"
              onConfirm={() => act("cancel", () => api.cancel(project.id))}
              busy={busy === "cancel"}
              buttonClass="group inline-flex items-center gap-2 rounded-full border border-line bg-white px-4 py-2.5 text-sm font-bold text-ink-600 shadow-soft transition hover:border-magenta/40 hover:bg-magenta-100/60 hover:text-magenta active:scale-95"
            >
              {busy !== "cancel" && (
                <span className="relative grid h-4 w-4 place-items-center">
                                    <span className="relative h-2.5 w-2.5 rounded-[3px] bg-current" />
                </span>
              )}
              Stop
            </ConfirmAction>
          )}
          {["error", "canceled"].includes(project.status) && <RetryButton busy={busy === "retry"} disabled={!!busy} onClick={() => act("retry", () => api.retry(project.id))} />}
          {project.status === "done" && clips.length > 0 && (
            <>
              {!partsMode && !recapMode && project.options?.mode !== "story" && !srcGone && (
                <button onClick={() => { setMore((v) => !v); setRestyle(false); }} className={`btn-ghost ${more ? "border-clay text-clay-600" : ""}`}>
                  <PlusIcon width="16" height="16" /> More clips
                </button>
              )}
              {!srcGone && (
                <button onClick={() => { setRestyle((v) => !v); setMore(false); }} className={`btn-ghost ${restyle ? "border-clay text-clay-600" : ""}`}>
                  <LayersIcon width="16" height="16" /> Restyle
                </button>
              )}
              {recapMode && !srcGone && (
                <button onClick={() => { setStudio((v) => !v); setShorts(false); }} className={`btn-ghost ${studio ? "border-clay text-clay-600" : ""}`}>
                  <CaptionsIcon width="16" height="16" /> Edit recap
                </button>
              )}
              {recapMode && !mediaGone && (
                <button onClick={() => setShorts((v) => !v)} className={`btn-ghost ${shorts ? "border-clay text-clay-600" : ""}`}>
                  <FilmIcon width="16" height="16" /> Make Shorts
                </button>
              )}
              {recapMode && !srcGone && !project.source?.dubOf && (
                <button onClick={() => setLangs((v) => !v)} className={`btn-ghost ${langs ? "border-clay text-clay-600" : ""}`}>
                  <CaptionsIcon width="16" height="16" /> Languages
                </button>
              )}
              {partsMode && clips.length > 1 && !mediaGone && (
                <button onClick={() => setSeries((v) => !v)} className={`btn-ghost ${series ? "border-clay text-clay-600" : ""}`}>
                  <CalendarIcon width="16" height="16" /> Schedule series
                </button>
              )}
              {!mediaGone && <button onClick={downloadAll} className="btn-ghost"><DownloadIcon width="16" height="16" /> Download all</button>}
            </>
          )}
          <ConfirmAction
            title="Delete this project?"
            body={`The video and ${clips.length ? `all ${clips.length} ${partsMode ? "parts" : "clips"}` : "everything made from it"} are removed for good.${working ? " Processing stops first." : ""}`}
            confirmLabel="Delete"
            cancelLabel="Cancel"
            onConfirm={() => act("delete", async () => { await api.remove(project.id); navigate("/projects"); })}
            busy={busy === "delete"}
            ariaLabel="Delete project"
            buttonClass="grid h-11 w-11 place-items-center rounded-full border border-line bg-white text-ink-500 shadow-soft transition hover:border-magenta/40 hover:bg-magenta-100/60 hover:text-magenta active:scale-95"
          >
            {busy !== "delete" && <TrashIcon width="17" height="17" />}
          </ConfirmAction>
        </div>
      </div>
      {isGuest && <GuestBanner hours={workspace?.limits?.guestTtlHours || 24} />}
      {actionError && <p className="mb-5 rounded-xl border border-magenta/30 bg-magenta-100 px-4 py-3 text-sm text-magenta">{actionError}</p>}

      {/* ------------------------------------------------ processing */}
      {working && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="min-w-0 space-y-6">
            <div className="card animate-fade-up overflow-hidden">
              <div className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
                <Ring pct={project.progress || 0} />
                <div className="min-w-0 flex-1">
                  <p className="kicker">{project.job === "rerender" ? "Restyling" : project.status === "queued" ? "Queued" : "Processing"}</p>
                  <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">
                    {project.job === "rerender" ? (partsMode ? "Restyling your parts" : "Restyling your clips") : project.status === "queued" ? "Up next in the queue" : partsMode ? "Splitting your video" : "Forging your clips"}
                  </h2>
                  <p className="mt-2 flex items-center gap-2 text-[15px] text-ink-600">
                    <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-clay" />
                    <span className="truncate">{project.message || "Starting…"}</span>
                  </p>
                  <p className="mt-1 text-sm text-ink-400">
                    {project.queuePosition
                      ? `Position ${project.queuePosition} in the queue`
                      : [eta(project, now), "you can close this tab, it keeps going"].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </div>
              <div className="px-6 sm:px-8"><div className="progress-track"><div className="progress-fill animate-stripes" style={{ width: `${Math.max(2, project.progress || 0)}%` }} /></div></div>
              <div className="p-6 sm:p-8"><StageTimeline stages={project.stages} mode={project.options?.mode} /></div>
            </div>

            {clips.length > 0 && (
              <section className="animate-fade-up">
                <h2 className="mb-4 font-display text-lg font-bold">
                  {clips.length} {partsMode ? (clips.length === 1 ? "part" : "parts") : clips.length === 1 ? "clip" : "clips"} ready so far
                  {project.totalClips ? <span className="ml-2 text-sm font-medium text-ink-400">of {project.totalClips}</span> : null}
                </h2>
                <ClipGrid clips={clips} onOpen={setOpenClip} posted={posted} />
              </section>
            )}
          </div>
          <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
            <ActivityFeed log={project.log} live={live} />
            <Details project={project} languages={workspace?.languages} />
          </aside>
        </div>
      )}

      {/* ------------------------------------------------ error / canceled */}
      {(project.status === "error" || (project.status === "canceled" && !clips.length)) && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="card animate-fade-up self-start p-6 sm:p-8">
            {project.status === "error" ? (
              <>
                {project.retryAt ? (
                  <>
                    <p className="kicker text-clay-600">Waiting</p>
                    <h2 className="mt-1.5 font-display text-2xl font-bold">The AI is busy right now</h2>
                    <p className="mt-3 text-[15px] text-ink-600">
                      RinDrow will carry on by itself at <b className="text-ink">{new Date(project.retryAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</b>. You can close this tab; nothing you have done so far is lost.
                    </p>
                    <p className="mt-2 text-sm text-ink-400">{project.error}</p>
                  </>
                ) : (
                  <>
                    <p className="kicker text-magenta">{project.interrupted ? "Interrupted" : "Failed"}</p>
                    <h2 className="mt-1.5 font-display text-2xl font-bold">{project.interrupted ? "The server restarted mid-job" : "Something went wrong"}</h2>
                    <p className="mt-3 text-[15px] text-ink-600">{project.error}</p>
                    <p className="mt-2 text-sm text-ink-400">Trying again resumes from where it stopped. Finished steps like transcription are reused.</p>
                  </>
                )}
                {/* The site blocked the link (bot check, age limit, private): uploading the file always works. */}
                {/prove it isn't a bot|age-restricted|can't be downloaded/i.test(project.error || "") && (
                  <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-clay/20 bg-clay-100/40 p-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1 text-sm text-ink-600">
                      <p className="font-semibold text-ink">Have the video file? Upload it instead.</p>
                      <p className="mt-0.5">Uploads skip the site's download limits and give the best quality. On a VPN, turning it off and trying again can also help.</p>
                    </div>
                    <a href="#/new" className="btn-primary shrink-0 justify-center px-5 py-2.5 text-sm"><PlusIcon width="15" height="15" /> Upload the file</a>
                  </div>
                )}
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <RetryButton big busy={busy === "retry"} disabled={!!busy} label={project.retryAt ? "Try now" : "Try again"} onClick={() => act("retry", () => api.retry(project.id))} />
                  <a href="#/" className="btn-ghost"><PlusIcon width="16" height="16" /> New project</a>
                </div>
                {/* Raw engine output is for staff only; users get the plain message above. */}
                {isAdmin && project.errorDetail && (
                  <details className="mt-5">
                    <summary className="cursor-pointer text-xs font-semibold text-ink-400 hover:text-ink">Technical details</summary>
                    <pre className="mt-2 max-h-72 overflow-auto rounded-xl border border-line bg-cream-50 p-4 text-xs text-ink-500">{project.errorDetail}</pre>
                  </details>
                )}
              </>
            ) : (
              <>
                <p className="kicker text-ink-400">Stopped</p>
                <h2 className="mt-1.5 font-display text-2xl font-bold">Processing was stopped</h2>
                <p className="mt-2 text-ink-500">Pick up where it left off. Nothing finished is lost.</p>
                <div className="mt-6"><RetryButton big busy={busy === "retry"} disabled={!!busy} onClick={() => act("retry", () => api.retry(project.id))} /></div>
              </>
            )}
          </div>
          <aside className="space-y-6"><ActivityFeed log={project.log} live={live} /><Details project={project} languages={workspace?.languages} /></aside>
        </div>
      )}

      {/* ------------------------------------------------ results */}
      {!working && more && project.status === "done" && <MorePanel project={project} have={clips.length} onDone={() => setMore(false)} />}
      {!working && recapMode && project.status === "done" && project.autoShorts && (
        <div className={`mb-6 flex flex-wrap items-center gap-3 rounded-xl2 px-4 py-3 text-sm ${project.autoShorts.error ? "bg-magenta-100/60 text-magenta" : "bg-clay-100/60 text-ink-600"}`}>
          <FilmIcon width="16" height="16" className={project.autoShorts.error ? "" : "text-clay"} />
          {project.autoShorts.error
            ? <span>{project.autoShorts.error}</span>
            : project.autoShorts.id
              ? <><span>Your Shorts from this recap are being made as their own project.</span><a href={`#/p/${project.autoShorts.id}`} className="font-semibold text-clay-600 hover:underline">Open the Shorts</a></>
              : <span>Starting your Shorts from this recap in a moment...</span>}
        </div>
      )}
      {!working && shorts && recapMode && project.status === "done" && <ShortsPanel project={project} onDone={() => setShorts(false)} />}
      {!working && studio && recapMode && project.status === "done" && <RecapStudio project={project} onClose={() => setStudio(false)} />}
      {!working && project.status === "done" && clips.length > 0 && <StorageNote storage={project.storage} />}
      {!working && series && partsMode && project.status === "done" && <SeriesPanel project={project} onDone={() => setSeries(false)} />}
      {!working && langs && recapMode && project.status === "done" && <LanguagesPanel project={project} onDone={() => setLangs(false)} />}
      {!working && recapMode && project.status === "done" && <FairUsePanel project={project} />}
      {!working && restyle && project.status === "done" && <RestylePanel project={project} workspace={workspace} onDone={() => setRestyle(false)} />}

      {project.status === "done" && clips.length === 0 && (
        <div className="card mx-auto flex max-w-xl flex-col items-center p-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-cream-100 text-ink-400"><FilmIcon width="26" height="26" /></span>
          <h2 className="mt-5 text-xl font-bold">No clips found</h2>
          <p className="mt-2 max-w-sm text-sm text-ink-500">
            We couldn't find clippable speech in this video{project.nFailed ? ` (${project.nFailed} clip${project.nFailed > 1 ? "s" : ""} failed quality checks)` : ""}.
            RinDrow works from spoken content. Try a video with clear narration or dialogue.
          </p>
          <a href="#/" className="btn-primary mt-6"><PlusIcon width="18" height="18" /> New project</a>
        </div>
      )}

      {!working && clips.length > 0 && (
        <section className="animate-fade-up">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <h2 className="font-display text-xl font-bold">
              {clips.length} {clips.length === 1 ? "clip" : "clips"} ready
              {project.nFailed > 0 && <span className="ml-2 text-sm font-medium text-ink-400">({project.nFailed} didn't pass QA)</span>}
            </h2>
            <span className="text-sm text-ink-400">{partsMode ? "In order · click a part to preview, download or publish" : "Sorted by how well each clip stands alone (not a view forecast) · click to preview, download or publish"}</span>
          </div>
          {!partsMode && !["recap", "story"].includes(project.options?.mode) && project.options?.n > clips.length && (
            <div className="mb-4 flex flex-col gap-3 rounded-xl border border-honey/30 bg-honey/10 px-4 py-3.5 text-sm text-ink-600 sm:flex-row sm:items-center">
              <InfoIcon width="18" height="18" className="hidden shrink-0 text-honey sm:block" />
              <span className="flex-1">
                {project.nFailed > 0 ? (
                  <><b className="text-ink-800">You asked for {project.options.n}. {project.nFailed} clip{project.nFailed === 1 ? "" : "s"} didn't pass our quality check.</b>{" "}
                  We'll try {project.nFailed === 1 ? "it" : "them"} again, and if that still fails, add extra picks so you get all {project.options.n}.</>
                ) : (
                  <><b className="text-ink-800">You asked for {project.options.n}, this video had {clips.length} strong standalone moment{clips.length === 1 ? "" : "s"}.</b>{" "}
                  We skip filler rather than pad the list. Want the full {project.options.n} anyway? We'll add extra picks from the rest of the video, marked as extras.</>
                )}
              </span>
              <button onClick={() => act("more", async () => { await api.more(project.id); load(); })} disabled={!!busy}
                className="btn-primary shrink-0 px-5 py-2.5 text-sm">
                {busy === "more" ? <Spinner width="16" height="16" /> : <PlusIcon width="16" height="16" />}
                Make {project.options.n - clips.length} more anyway
              </button>
            </div>
          )}
          <ClipGrid clips={clips} onOpen={setOpenClip} posted={posted} />
        </section>
      )}

      <ClipModal
        clip={currentClip}
        projectId={project.id}
        sourceTitle={project.source?.title || ""}
        recap={recapMode}
        editable={!recapMode && project.options?.mode !== "story"}
        onClose={() => setOpenClip(null)}
        onPrev={clipIndex > 0 ? () => setOpenClip(clips[clipIndex - 1]) : null}
        onNext={clipIndex >= 0 && clipIndex < clips.length - 1 ? () => setOpenClip(clips[clipIndex + 1]) : null}
      />
    </div>
  );
}
