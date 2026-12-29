import { useEffect, useMemo, useRef, useState } from "react";
import { UploadIcon, LinkIcon, ArrowRight, Spinner, FilmIcon, CpuIcon, ChevronDown, XIcon, LockIcon, BoltIcon, InfoIcon } from "./Icons.jsx";
import { api, createProject, newIdempotencyKey, useHealth } from "../api.js";
import { creditBreakdown } from "../pricing.js";
import { authApi, requireAccount, useAuth } from "../auth.js";
import WatermarkPicker, { DEFAULT_WATERMARK, SoundPicker, watermarkPayload } from "./WatermarkPicker.jsx";
import CaptionPlacement from "./CaptionPlacement.jsx";
import CaptionPreview, { STYLE_LOOKS, CAPTION_SIZES } from "./CaptionPreview.jsx";
import { pendingUpload } from "./CreateHero.jsx";
import VoicePreview from "./VoicePreview.jsx";
import StyleBreakdown from "./StyleBreakdown.jsx";
import { normalizeLink } from "../linkUrl.js";
import NicheNote from "./NicheNote.jsx";
import StoryMedia, { scriptLines } from "./StoryMedia.jsx";

const ASPECTS = ["9:16", "4:5", "1:1", "16:9", "original"];
const COUNTS = [3, 5, 8, 10, 15, 20];  // or Custom: any number up to 50
const STYLES = [
  ["bold_center", "Bold"],
  ["karaoke", "Karaoke"],
  ["clean_lower", "Clean lower"],
  ["boxed", "Boxed"],
  ["bold_yellow", "Bold yellow"],
  ["neon", "Neon"],
  ["minimal", "Minimal"],
  ["impact", "Impact"],
];
const FRAMING = [
  ["smart", "Smart layouts", "Changes layout as people talk: close-up, two stacked, wide shot plus speaker"],
  ["auto", "Auto", "Tracks faces; keeps the whole frame for screen recordings"],
  ["crop", "Face crop", "Always crop to follow the speaker"],
  ["fit", "Fit + blur", "Whole frame over a blurred fill"],
  ["split", "Split speakers", "Several people in a wide shot? Show each in their own panel (up to 5)"],
];
export const SMART_LAYOUTS = [
  ["auto", "Auto mix", "We pick and mix layouts as the conversation moves, so clips never sit on one frame"],
  ["solo", "Solo", "One speaker fills the frame"],
  ["duo", "Duo", "Two people stacked, the one talking on top"],
  ["reaction", "Reaction", "The speaker on top, a listener's reaction below"],
  ["context", "Context", "The wide shot on top, the speaker below"],
  ["trio", "Trio", "The wide shot on top, two faces below"],
];
// Clip length presets in seconds. Auto = 15-90s, shorter when a video has little speech.
const LENGTHS = [
  ["auto", "Auto", null, null],
  ["short", "Short", 15, 30],
  ["medium", "Medium", 30, 60],
  ["long", "Long", 60, 90],
  ["custom", "Custom", null, null],
];
const mmss = (s) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};
// "Split into parts" presets: [id, label, target seconds, hard cap, hint]
const PART_PRESETS = [
  ["1", "1 min", 58, 60, "Short teasers"],
  ["3", "3 min", 170, 180, "Shorts & Reels limit"],
  ["5", "5 min", 300, null, "Great for series"],
  ["10", "10 min", 570, 600, "TikTok limit"],
  ["custom", "Custom", null, null, "Any length"],
];
// Same balancing the engine uses: 20 min at 5 min -> 4 parts; 21 min -> 4 of 5:15.
export function partPlan(duration, target, cap) {
  if (!duration || !target) return null;
  const max = cap || target * 1.15;
  let n = Math.max(1, Math.round(duration / target));
  while (duration / n > max * 0.97) n += 1;
  return { n, each: duration / n };
}

function readDuration(file) {
  return new Promise((resolve) => {
    if (!file) return resolve(null);
    const el = document.createElement(file.type.startsWith("audio") ? "audio" : "video");
    const url = URL.createObjectURL(file);
    const done = (v) => { URL.revokeObjectURL(url); resolve(v); };
    el.preload = "metadata";
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : null);
    el.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    el.src = url;
  });
}

export function LanguageSelect({ value, onChange, languages, disabled, includeOriginal = true, originalLabel = "Original language", className = "" }) {
  const entries = Object.entries(languages || {}).sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}
      className={`input cursor-pointer appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%238C88A3%22 stroke-width=%222.5%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[right_0.9rem_center] bg-no-repeat pr-9 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}>
      {includeOriginal && <option value="">{originalLabel}</option>}
      {entries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
    </select>
  );
}
// Edit intensity: one choice that sets the editing switches (they stay editable under Effects).
export const INTENSITIES = [
  { id: 0, label: "As shot", hint: "No extra editing. Captions and your look only.", set: { smartCuts: false, pace: false, coldOpen: false, maxEdit: false, sfx: "off" } },
  { id: 1, label: "Clean", hint: "Cuts dead air, um, uh and stutters. Laughs and reactions stay.", set: { smartCuts: true, pace: true, coldOpen: false, maxEdit: false, sfx: "off" } },
  { id: 2, label: "Punchy", hint: "Clean, plus each clip opens on its strongest line, with soft sound effects.", set: { smartCuts: true, pace: true, coldOpen: true, maxEdit: false, sfx: "subtle" } },
  { id: 3, label: "Max", hint: "Punchy, plus punch-ins on every other line and bigger sound effects.", set: { smartCuts: true, pace: true, coldOpen: true, maxEdit: true, sfx: "punchy" } },
];
export const intensityOf = (o) => INTENSITIES.find((l) => Object.entries(l.set).every(([k, v]) => (o[k] ?? (k === "sfx" ? "off" : false)) === v))?.id ?? null;

const EXTS = [".mp4", ".mov", ".mkv", ".webm", ".m4v", ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"];

const HOW = {
  clips: { title: "Find the best clips", steps: [
    ["Add a long video", "A podcast, stream, interview or talk. Upload it or paste a link."],
    ["AI picks the moments", "It scores every part for a strong hook and a clean ending, then frames the speaker."],
    ["Review and post", "Edit captions, trim, add B-roll, then publish or schedule to your channels."],
  ] },
  recap: { title: "Movie recap", steps: [
    ["Add a film or episode", "A file you own or have the rights to recap."],
    ["AI writes the recap", "It follows the story, picks the scenes and a narrator reads it."],
    ["Pick the format", "Full recap or Shorts, any size, in up to 7 languages."],
  ] },
  story: { title: "Story video", steps: [
    ["Give a topic or a script", "The AI writes scenes from a topic, or paste your own words."],
    ["Voice, footage, captions", "A narrator reads it over stock footage that changes every few seconds."],
    ["Render and post", "Any format, with headings on key points and word-by-word captions."],
  ] },
  parts: { title: "Split into parts", steps: [
    ["Add a long video", "Upload it or paste a link."],
    ["Cut into parts", "Even parts at the length you choose, labelled Part 1, Part 2, Part 3."],
    ["Post in order", "Schedule them as a series so viewers come back for the next one."],
  ] },
};

function HowPanel({ mode, look = null }) {
  const how = look ? {
    title: "Use this look",
    steps: [
      ["Add your video", "Drop it on the left or paste a link: the video you filmed from the shot list, or any video you want in this style."],
      ["The look is applied", `${STYLE_LOOKS[look.captionStyle]?.label || "Matching"} captions, ${look.aspect || "9:16"}${INTENSITIES[look.intensity] ? `, ${INTENSITIES[look.intensity].label.toLowerCase()} editing` : ""}${look.broll && look.broll !== "off" ? ", B-roll" : ""}. Change anything once your video is in.`],
      ["Get your clips", "Short clips in this style with captions burned in, ready to edit, post or schedule. Usually a few minutes."],
    ],
  } : (HOW[mode] || HOW.clips);
  return (
    <aside className="rounded-2xl bg-cream-50 p-5" aria-label="What happens next">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">What happens next</p>
      <p className="mt-1 font-display text-base font-extrabold text-ink">{how.title}</p>
      <ol className="mt-4 grid gap-4">
        {how.steps.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-clay-100 text-xs font-bold text-clay-600">{i + 1}</span>
            <span>
              <span className="block text-sm font-semibold text-ink">{t}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">{d}</span>
            </span>
          </li>
        ))}
      </ol>
    </aside>
  );
}

const MUSIC_MOODS = [["off", "Off"], ["auto", "Auto"], ["calm", "Calm"], ["upbeat", "Upbeat"], ["dramatic", "Dramatic"]];

// Background music under the voice: RinDrow's own tracks by mood (made by code, nobody can
// claim them) or tracks from the admin's library. It drops while someone speaks.
export function MusicField({ value, onChange, tracks, mode }) {
  const track = tracks.find((t) => t.id === value);
  const previewId = value === "auto" ? "calm" : value;
  return (
    <div className="grid gap-1 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-semibold text-ink-500">Music</span>
        {MUSIC_MOODS.map(([id, label]) => (
          <Chip key={id} active={value === id} onClick={() => onChange(id)}>{label}</Chip>
        ))}
        {tracks.map((t) => (
          <Chip key={t.id} active={value === t.id} onClick={() => onChange(t.id)} title={t.credit ? `Credit: ${t.credit}` : undefined}>{t.title}</Chip>
        ))}
        {value !== "off" && <VoicePreview src={`/api/music/${encodeURIComponent(previewId)}/preview`} what="track" />}
      </div>
      <p className="text-xs text-ink-400">
        {value === "off"
          ? (mode === "recap" ? "The film's own sound plays under the narration." : "No music. Turn it on for a soft track under the voice.")
          : track
            ? `${track.title}${track.credit ? `, by ${track.credit}` : ""}. It loops under the voice and drops while someone speaks.${track.credit ? " Credit the artist in your description." : ""}`
            : `${value === "auto" ? "A mood picked for the video" : `A ${value} track`}, made by RinDrow, so nobody can claim it. It loops under the voice and drops while someone speaks.`}
      </p>
    </div>
  );
}

// the same post, whatever the link's form: no protocol, www, query or trailing slash
const sameLink = (a, b) => {
  const k = (u) => String(u || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^(www|m|web)\./, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  return !!a && !!b && k(a) === k(b);
};

function Chip({ active, onClick, children, title, disabled = false }) {
  return (
    <button type="button" title={title} onClick={onClick} disabled={disabled} className={`chip ${active ? "chip-on" : "chip-off"} disabled:cursor-not-allowed disabled:opacity-50`}>
      {children}
    </button>
  );
}

function Field({ label, children, className = "" }) {
  return (
    <div className={className}>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Toggle({ on, onChange, label, hint }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => onChange(!on)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${on ? "bg-clay" : "bg-cream-200"}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </button>
      <span>
        <span className="block text-sm font-medium text-ink">{label}</span>
        {hint && <span className="block text-xs text-ink-400">{hint}</span>}
      </span>
    </label>
  );
}

const fmtSize = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

// Download quality for links. Lower = smaller and faster (a 3 h talk is about
// 2.4 GB at 1080p, 1.1 GB at 720p, 0.7 GB at 480p).
const QUALITIES = [
  ["1080", "1080p", "Sharpest clips. Largest download."],
  ["720", "720p", "About half the download. Still sharp on phones."],
  ["480", "480p", "Smallest and fastest. Clips look softer."],
];

// Movie recap choices (the server checks the same lists).
const RECAP_STYLES = [
  ["dramatic", "Dramatic", "Suspense and cliffhanger turns, like the big recap channels."],
  ["funny", "Funny", "Playful, sarcastic commentary on the characters' choices."],
  ["explained", "Explained", "Tells the story in order and explains the twists and the ending."],
  ["fast", "Fast", "The whole story at speed, no filler."],
];
export const RECAP_VOICES = [
  ["am_michael", "Michael: calm, US male"],
  ["am_fenrir", "Fenrir: deep, US male"],
  ["am_puck", "Puck: lively, US male"],
  ["bm_george", "George: storyteller, UK male"],
  ["bm_fable", "Fable: UK male"],
  ["af_heart", "Heart: warm, US female"],
  ["af_bella", "Bella: bright, US female"],
  ["af_nicole", "Nicole: soft, US female"],
  ["bf_emma", "Emma: UK female"],
];

// Story videos: no source video. Free narrators per language (the server checks the same lists).
const STORY_STYLES = [
  ["explainer", "Explainer", "Explains the topic step by step with concrete examples."],
  ["story", "Story", "Told as a story: a hook, rising tension and a satisfying ending."],
  ["facts", "Fast facts", "Surprising facts one after another, each a mini reveal."],
  ["motivation", "Motivation", "Direct, punchy lines to the viewer, building to a strong close."],
];
const STORY_LENGTHS = [[0.5, "30 s"], [1, "1 min"], [1.5, "90 s"], [3, "3 min"], [5, "5 min"]];
const LANG_VOICES = {
  English: RECAP_VOICES,
  Spanish: [["em_alex", "Alex: male"], ["ef_dora", "Dora: female"]],
  French: [["ff_siwis", "Siwis: female"]],
  Portuguese: [["pm_alex", "Alex: Brazilian male"], ["pf_dora", "Dora: Brazilian female"]],
  Hindi: [["hm_omega", "Omega: male"], ["hf_alpha", "Alpha: female"]],
  Italian: [["im_nicola", "Nicola: male"], ["if_sara", "Sara: female"]],
  Chinese: [["zm_yunxi", "Yunxi: Mandarin male"], ["zf_xiaoxiao", "Xiaoxiao: Mandarin female"]],
};

export default function Uploader({ onCreated, preset = null, wide = false, onLayout = null }) {
  const health = useHealth();
  const [mode, setMode] = useState("upload");
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState("");
  const [quality, setQuality] = useState("1080");
  const [aspect, setAspect] = useState("9:16");
  // Settings that won on Results ("Use what works"), as the starting point.
  const learned = useMemo(() => { try { return JSON.parse(localStorage.getItem("rf_defaults") || "{}"); } catch { return {}; } }, []);
  const [captionStyle, setCaptionStyle] = useState(learned.captionStyle || "bold_center");
  const [model, setModel] = useState("base");
  const [n, setN] = useState(8);
  const [customN, setCustomN] = useState(false);
  const [reframe, setReframe] = useState("smart");
  const [hookTitle, setHookTitle] = useState(true);
  const [progressBar, setProgressBar] = useState(false);
  const [fadeOut, setFadeOut] = useState(true);
  const [loopEnd, setLoopEnd] = useState(false);
  const [denoise, setDenoise] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [aiCaptions, setAiCaptions] = useState(true);
  const [maxEdit, setMaxEdit] = useState(false);
  const [smartCuts, setSmartCuts] = useState(false);
  const [coldOpen, setColdOpen] = useState(learned.coldOpen === true);
  const [pace, setPace] = useState(false);
  const [grade, setGrade] = useState("");
  // background music: off | auto | calm | upbeat | dramatic | a library track id. Story videos start on auto.
  const [music, setMusic] = useState(null); // null = the mode's default
  const [tracks, setTracks] = useState([]);
  useEffect(() => { api.music().then((r) => setTracks(r.tracks || [])).catch(() => setTracks([])); }, []);
  const [broll, setBroll] = useState(["light", "more"].includes(learned.broll) ? learned.broll : "off");
  const [layoutLock, setLayoutLock] = useState("auto");
  const [borders, setBorders] = useState("none");
  const [layoutStay, setLayoutStay] = useState(false);
  const [trimSilence, setTrimSilence] = useState(true);
  const [captionLang, setCaptionLang] = useState("");
  const [speechLang, setSpeechLang] = useState(""); // "" = auto-detect spoken language (free, Whisper)
  const [lengthMode, setLengthMode] = useState("auto");
  const [projectMode, setProjectMode] = useState("clips");
  const [recapStyle, setRecapStyle] = useState("dramatic");
  const [recapMinutes, setRecapMinutes] = useState(10);
  const [recapVoice, setRecapVoice] = useState("am_michael");
  const [recapSpoilers, setRecapSpoilers] = useState(true);
  const [elVoices, setElVoices] = useState([]);
  const [clone, setClone] = useState({ open: false, url: "", topic: "", busy: null, error: null, result: null });
  const [recapNotes, setRecapNotes] = useState("");
  const [recapRights, setRecapRights] = useState(false);
  const [recapStrength, setRecapStrength] = useState("standard");
  const [autoShorts, setAutoShorts] = useState(0);
  const [story, setStory] = useState({ own: false, topic: "", script: "", style: "explainer", minutes: 1, language: "English", voice: "am_michael" });
  const [storyMedia, setStoryMedia] = useState([]); // your own images and clips for story scenes
  const setSt = (patch) => setStory((x) => ({ ...x, ...patch })); // recap: also cut it into vertical Shorts of N seconds
  const [partPreset, setPartPreset] = useState("5");
  const [customMin, setCustomMin] = useState(5);
  const [customSec, setCustomSec] = useState(0);
  const [partLabel, setPartLabel] = useState(false);
  const [cleanMetadata, setCleanMetadata] = useState(true);
  const [creator, setCreator] = useState(() => localStorage.getItem("rf_creator") || "");
  const [duration, setDuration] = useState(null);
  const [minLen, setMinLen] = useState(learned.minLen || 20);
  const [maxLen, setMaxLen] = useState(learned.maxLen || 45);
  const [wm, setWm] = useState(DEFAULT_WATERMARK);
  const [sfx, setSfx] = useState("off");
  const [capPlace, setCapPlace] = useState({ y: null, animation: null });
  const [captionSize, setCaptionSize] = useState("m");
  const [hoverStyle, setHoverStyle] = useState(null);
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [normalizeAudio, setNormalizeAudio] = useState(true);
  const [instruction, setInstruction] = useState("");
  const [vocabulary, setVocabulary] = useState("");
  const [more, setMore] = useState(false);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState(null);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);
  const abortRef = useRef(null);
  const keyRef = useRef(null);

  // Industry playbooks ("Use this setup") pre-fill the form.
  useEffect(() => {
    if (!preset) return;
    if (preset.aspect) setAspect(preset.aspect);
    if (preset.captionStyle) setCaptionStyle(preset.captionStyle);
    if (preset.n) { setN(preset.n); setCustomN(!COUNTS.includes(preset.n)); }
    if (preset.reframe) setReframe(preset.reframe);
    if (preset.lengthMode) setLengthMode(preset.lengthMode);
    if (preset.projectMode) setProjectMode(preset.projectMode);
    if (preset.url) { setMode("link"); setUrl(preset.url); }
    if (preset.sfx) setSfx(preset.sfx);
    if (preset.progressBar != null) setProgressBar(preset.progressBar);
    if (preset.instruction != null) setInstruction(preset.instruction);
    // a look from Remake a style / Copy a look
    if (preset.burnCaptions != null) setBurnCaptions(preset.burnCaptions !== false);
    if (preset.captionY !== undefined || preset.captionAnimation !== undefined) setCapPlace({ y: preset.captionY ?? null, animation: preset.captionAnimation ?? null });
    if (preset.hookTitle != null) setHookTitle(!!preset.hookTitle);
    if (INTENSITIES[preset.intensity]) setIntensity(preset.intensity);
    if (["off", "light", "more"].includes(preset.broll)) setBroll(preset.broll);
    // "Make my take" from Trends: a story video with the topic written for it
    if (preset.storyTopic) {
      setStory((s) => ({
        ...s, own: false, topic: String(preset.storyTopic).slice(0, 500),
        ...(STORY_STYLES.some(([k]) => k === preset.storyStyle) ? { style: preset.storyStyle } : {}),
        ...(STORY_LENGTHS.some(([m]) => m === preset.storyMinutes) ? { minutes: preset.storyMinutes } : {}),
      }));
    }
    setMore(preset.openEffects ?? !preset.projectMode);
  }, [preset]);

  // Recaps start on the film's own shape; vertical is a choice, never a surprise crop.

  const intensity = intensityOf({ smartCuts, pace, coldOpen, maxEdit, sfx });
  const setIntensity = (id) => {
    const v = INTENSITIES[id].set;
    setSmartCuts(v.smartCuts); setPace(v.pace); setColdOpen(v.coldOpen); setMaxEdit(v.maxEdit); setSfx(v.sfx);
  };

  const maxMb = health?.limits?.maxUploadMb || 2048;
  const fileError = useMemo(() => {
    if (!file) return null;
    const ext = `.${file.name.split(".").pop()}`.toLowerCase();
    if (!EXTS.includes(ext)) return `Unsupported file type (${ext}).`;
    if (file.size > maxMb * 1024 * 1024) return `File is ${fmtSize(file.size)}. The limit is ${maxMb} MB.`;
    return null;
  }, [file, maxMb]);

  const link = normalizeLink(url);
  const validUrl = !!link;
  const { user, workspace } = useAuth();
  // the user's own ElevenLabs voices for the recap narrator (empty without a key)
  useEffect(() => {
    if (!["recap", "story"].includes(projectMode) || !user) return;
    let alive = true;
    authApi.voices().then((r) => { if (alive) setElVoices(r.voices || []); }).catch(() => {});
    return () => { alive = false; };
  }, [projectMode, user]);

  const allowedModels = user?.models || ["base"];
  const [kits, setKits] = useState([]);
  const [brandKitId, setBrandKitId] = useState("none");
  useEffect(() => {
    if (!user) { setKits([]); setBrandKitId("none"); return; }
    api.brandKits().then(({ kits: k }) => {
      setKits(k);
      const def = k.find((x) => x.isDefault);
      if (def) setBrandKitId(def.id);
    }).catch(() => {});
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (user && !allowedModels.includes(model)) setModel(allowedModels[allowedModels.length - 1]);
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  const lengthBand = useMemo(() => {
    if (lengthMode === "custom") {
      const lo = Math.max(5, Math.min(175, Math.round(Number(minLen) || 5)));
      const hi = Math.max(lo + 3, Math.min(180, Math.round(Number(maxLen) || lo + 3)));
      return { minLen: lo, maxLen: hi };
    }
    const preset = LENGTHS.find(([k]) => k === lengthMode);
    return preset?.[2] ? { minLen: preset[2], maxLen: preset[3] } : {};
  }, [lengthMode, minLen, maxLen]);
  const storyReady = story.own ? story.script.trim().length >= 20 : story.topic.trim().length >= 3;
  const hasInput = projectMode === "story" ? storyReady : mode === "upload" ? (!!file && !fileError) : validUrl;
  const storySecs = Math.round(story.own ? Math.max(15, story.script.trim().split(/\s+/).length / 2.5) : story.minutes * 60);
  // Credit estimate (Summary panel), mirroring the server's pricing so what we
  // show is what gets charged. For links the duration isn't known until fetch.
  const pricing = health?.pricing;
  const estimate = useMemo(() => {
    if (!pricing?.clips) return null;
    const options = projectMode === "story"
      ? { mode: "story", story: { minutes: story.minutes, script: story.own ? story.script : "" } }
      : projectMode === "recap" ? { mode: "recap", recapStrength }
        : { mode: projectMode, n, broll, captionLang };
    const r = creditBreakdown(pricing, { durationSec: duration || 0, options });
    return { ...r, known: projectMode === "story" ? true : mode === "upload" ? !!duration : false };
  }, [pricing, duration, captionLang, mode, projectMode, story.minutes, story.own, story.script, recapStrength, n, broll]);
  const notEnough = !!(user && estimate && estimate.known && user.credits < estimate.total);
  // New project on a wide screen: what to make, the video and the summary on the left (kept in
  // view), every setting on the right. The landing page and small screens stay one column.
  const twoCol = wide && hasInput;
  useEffect(() => { onLayout?.(twoCol); }, [twoCol, onLayout]);
  const mediaUploading = projectMode === "story" && storyMedia.some((m) => m.status === "uploading");
  const canSubmit = hasInput && !busy && !notEnough && !mediaUploading && (projectMode !== "recap" || recapRights);

  useEffect(() => {
    let alive = true;
    setDuration(null);
    if (mode === "upload" && file) readDuration(file).then((d) => alive && setDuration(d));
    return () => { alive = false; };
  }, [file, mode]);

  const partTarget = useMemo(() => {
    if (partPreset === "custom") {
      const s = Math.max(15, (Number(customMin) || 0) * 60 + (Number(customSec) || 0));
      return { len: s, max: null };
    }
    const p = PART_PRESETS.find(([k]) => k === partPreset);
    return { len: p[2], max: p[3] };
  }, [partPreset, customMin, customSec]);
  const plan = duration ? partPlan(duration, partTarget.len, partTarget.max) : null;
  const suggestions = useMemo(() => {
    if (!duration || duration < 60) return [];
    const out = [];
    for (const n of [2, 3, 4, 5, 6, 8, 10, 12]) {
      const each = duration / n;
      if (each >= 30 && each <= 3 * 3600) out.push({ n, each });
    }
    return out.slice(0, 6);
  }, [duration]);
  const applySplit = (n) => {
    const each = Math.ceil(duration / n) + 1;
    setPartPreset("custom");
    setCustomMin(Math.floor(each / 60));
    setCustomSec(each % 60);
  };

  // A video picked from the workspace's "Upload a video" button.
  useEffect(() => {
    if (pendingUpload.file) {
      const f = pendingUpload.file;
      pendingUpload.file = null;
      setMode("upload");
      pickFile(f);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function pickFile(f) {
    setFile(f || null);
    setError(null);
    keyRef.current = null; // a different file is a different request
  }

  const submitRef = useRef(null);
  useEffect(() => { submitRef.current = submit; });
  async function submit() {
    if (!canSubmit) return;
    // Guests can generate right away; downloading and publishing ask them to
    // sign up (their projects move into the new account).
    setBusy(true);
    setError(null);
    setUploadPct(mode === "upload" ? 0 : null);
    // Same key for every retry of THIS submission: a network blip + retry can
    // never create two jobs.
    keyRef.current ||= newIdempotencyKey();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const opts = {
          aspect, captionStyle, model, n, reframe, hookTitle, progressBar, fadeOut,
          denoise, mirror, aiCaptions, maxEdit, smartCuts, coldOpen, pace, loopEnd, grade: grade || null, broll: projectMode === "recap" ? "off" : broll, music: music ?? (projectMode === "story" ? "auto" : "off"), layoutLock, borders, layoutStay, trimSilence, captionLang: captionLang || null, language: speechLang || null, cleanMetadata, creator: creator.trim() || null,
          ...(mode === "link" ? { quality } : {}),
          ...(projectMode === "story"
            ? { mode: "story", storyTopic: story.own ? "" : story.topic.trim(), storyScript: story.own ? story.script.trim() : "",
                storyStyle: story.style, storyMinutes: story.minutes, storyLanguage: story.language, storyVoice: story.voice,
                storyMedia: storyMedia.filter((m) => m.status === "ready").map((m) => ({ id: m.id, line: story.own ? m.line : null, sound: m.sound || "auto" })) }
            : projectMode === "parts"
            ? { mode: "parts", partLen: partTarget.len, partMax: partTarget.max || undefined, partLabel }
            : projectMode === "recap"
              ? { mode: "recap", recapStyle, recapMinutes, recapVoice, recapSpoilers, recapNotes: recapNotes.trim() || null, recapRights, recapStrength, autoShortsLen: autoShorts || null }
              : { mode: "clips", ...lengthBand }),
          brandKitId: brandKitId !== "none" ? brandKitId : undefined,
          ...watermarkPayload(wm), sfx, burnCaptions, normalizeAudio,
          captionY: capPlace.y, captionAnimation: capPlace.animation, captionSize,
          instruction: instruction.trim() || null,
          vocabulary: vocabulary.trim() || null,
          durationSec: projectMode === "story" ? storySecs : duration || 0,
      };
      // Confirm the shown price (spending safety). Best-effort: if the quote
      // can't be fetched, the server still checks the balance and daily cap.
      let quoteToken;
      if (user) {
        try { quoteToken = (await api.quote(opts)).token; } catch { /* non-fatal */ }
      }
      const { id } = await createProject({
        file: projectMode !== "story" && mode === "upload" ? file : null,
        url: projectMode === "story" ? undefined : link || url.trim(),
        options: quoteToken ? { ...opts, quoteToken } : opts,
        idempotencyKey: keyRef.current,
        onProgress: setUploadPct,
        signal: controller.signal,
      });
      keyRef.current = null;
      onCreated(id);
    } catch (e) {
      if (e.code === "auth_required") {
        // Guest hit a limit: sign up, then the same upload runs (same idempotency key).
        setBusy(false);
        setUploadPct(null);
        requireAccount(e.message).then(() => submitRef.current?.()).catch(() => {});
        return;
      }
      if (e.status !== -1) setError(e.message);
    } finally {
      setBusy(false);
      setUploadPct(null);
      abortRef.current = null;
    }
  }

  const actions = (
    <>
      {estimate && (
        <div className="mt-6 rounded-xl2 border border-line bg-cream-50 p-4">
          <p className="label flex items-center gap-1.5"><BoltIcon width="12" height="12" className="text-honey" /> Summary</p>
          <ul className="mt-1 divide-y divide-line/70 text-sm">
            {estimate.items.map((it) => (
              <li key={it.label} className="flex items-center justify-between py-1.5 text-ink-600">
                <span>{it.label}</span>
                <span className={it.free ? "font-semibold text-pine" : "font-semibold tabular-nums text-ink"}>
                  {it.free ? "Free" : `${it.credits} credit${it.credits === 1 ? "" : "s"}`}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
            <span className="font-display font-bold text-ink">Total</span>
            <span className="font-display font-extrabold tabular-nums text-ink">
              {estimate.total} credit{estimate.total === 1 ? "" : "s"}{!estimate.known && mode === "link" ? " +" : ""}
            </span>
          </div>
          {!estimate.known && (
            <p className="mt-1 text-xs text-ink-400">{mode === "link" ? "Final cost is set once we fetch the video." : "Add a video to see the exact cost."}</p>
          )}
          {user && <p className="mt-1 text-xs text-ink-400">You have {user.credits?.toLocaleString?.() ?? user.credits} credits.</p>}
          {notEnough && (
            <p className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-magenta/30 bg-magenta-100 px-3 py-2 text-xs font-semibold text-magenta">
              Not enough credits for this video.
              <a href="#/billing" className="underline underline-offset-2">Add credits or upgrade</a>
            </p>
          )}
        </div>
      )}

      {error && (
        <p className="mt-5 animate-fade-up rounded-xl border border-magenta/30 bg-magenta-100 px-4 py-3 text-sm text-magenta">{error}</p>
      )}

      {uploadPct != null ? (
        <div className="mt-6 animate-fade-up">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium text-ink">{uploadPct < 100 ? `Uploading… ${uploadPct}%` : "Starting the job…"}</span>
            <button type="button" onClick={() => abortRef.current?.abort()} className="inline-flex items-center gap-1 text-ink-500 hover:text-clay-600">
              <XIcon width="14" height="14" /> Cancel
            </button>
          </div>
          <div className="progress-track"><div className="progress-fill animate-stripes" style={{ width: `${uploadPct}%` }} /></div>
        </div>
      ) : (
        <button type="button" onClick={submit} disabled={!canSubmit} className="btn-primary mt-6 w-full text-[15px]">
          {busy ? <><Spinner width="18" height="18" /> Starting…</> : <>{projectMode === "parts" ? (plan ? `Split into ${plan.n} part${plan.n === 1 ? "" : "s"}` : "Split into parts") : projectMode === "recap" ? (recapRights ? "Make my recap" : "Confirm your rights to the video above") : projectMode === "story" ? "Make the story video" : "Generate clips"} <ArrowRight width="18" height="18" /></>}
        </button>
      )}
      <p className="mt-3 text-center text-xs text-ink-400">{user ? "Free to start · download and publish when your clips are ready" : "No sign-up needed to try · create a free account to download and publish"}</p>
    </>
  );

  return (
    <div className="card p-5 text-left sm:p-6">
      <div className={twoCol ? "grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] xl:gap-8" : ""}>
      <div className={twoCol ? "xl:sticky xl:top-4 xl:self-start" : ""}>
      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-400">What do you want to make?</p>
        <div role="radiogroup" aria-label="What should we make?" className={`mb-5 grid grid-cols-2 ${twoCol ? "gap-2" : "gap-3 lg:grid-cols-4"}`}>
          {[
            ["clips", "Find the best clips", "AI finds the strongest moments in a long video", (
              <svg key="c" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.8" fill="currentColor" /></svg>
            )],
            ["recap", "Movie recap", "A narrated recap of a film or episode", (
              <svg key="r" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 9h18M7 5v4M12 5v4M17 5v4" /><path d="M10 12.5v4l3.5-2z" fill="currentColor" /></svg>
            )],
            ["story", "Story video", "From a topic or your script. No video needed", (
              <svg key="s" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h16v11H4z" /><path d="M8 20h8" /><path d="M9 9h6M9 12h4" /></svg>
            )],
            ["parts", "Split into parts", "The whole video as Part 1, Part 2, Part 3", (
              <svg key="p" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="5" height="14" rx="1.5" /><rect x="9.5" y="5" width="5" height="14" rx="1.5" /><rect x="16" y="5" width="5" height="14" rx="1.5" /></svg>
            )],
          ].map(([k, title, desc, icon]) => (
            <button key={k} type="button" role="radio" aria-checked={projectMode === k} onClick={() => setProjectMode(k)}
              className={`flex h-full flex-col gap-3 rounded-2xl border p-4 text-left transition ${projectMode === k ? "border-clay bg-clay-100/50 ring-1 ring-clay shadow-[0_10px_30px_-18px_rgba(108,71,255,0.8)]" : "border-line bg-white hover:-translate-y-0.5 hover:border-clay-300"}`}>
              <span className="flex w-full items-center">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition ${projectMode === k ? "bg-clay text-white" : "bg-cream-100 text-ink-500"}`}>{icon}</span>
                <span aria-hidden="true" className={`ml-auto grid h-5 w-5 place-items-center rounded-full border-2 transition ${projectMode === k ? "border-clay bg-clay" : "border-line"}`}>
                  {projectMode === k && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
              </span>
              <span>
                <span className="block font-display text-[15px] font-extrabold leading-tight text-ink">{title}</span>
                <span className="mt-1 block text-xs leading-snug text-ink-500">{desc}</span>
              </span>
            </button>
          ))}
        </div>
      <div className={wide && !hasInput ? "grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]" : ""}>
      <div className="min-w-0">
      {projectMode === "story" && (
        <div className="grid min-w-0 grid-cols-1 gap-3">
          <div className="inline-flex w-fit rounded-full border border-line bg-cream-50 p-1">
            {[[false, "From a topic"], [true, "My own script"]].map(([own, label]) => (
              <button key={label} type="button" onClick={() => setSt({ own })}
                className={`rounded-full px-4 py-2 text-sm font-medium transition ${story.own === own ? "bg-ink text-cream-50 shadow-soft" : "text-ink-500 hover:text-ink"}`}>{label}</button>
            ))}
          </div>
          {story.own ? (
            <>
              <textarea className="input min-h-[160px] resize-y" maxLength={20000} value={story.script} onChange={(e) => setSt({ script: e.target.value })}
                placeholder="Paste your script. Each sentence is read by the narrator; the footage follows what it says." aria-label="Your script" />
              <p className="text-xs text-ink-400">About {Math.max(1, Math.round(storySecs / 60 * 10) / 10)} min of narration. With an AI key, the AI picks the footage and adds headings for key points; without one, the footage comes from the words in each line.</p>
            </>
          ) : (
            <>
              <textarea className="input min-h-[88px] resize-y" maxLength={500} value={story.topic} onChange={(e) => setSt({ topic: e.target.value })}
                placeholder="What's the video about? e.g. why honey never spoils, or 5 habits of people who wake up early" aria-label="Your topic" />
              <NicheNote text={story.topic} />
              <p className="text-xs text-ink-400">Your connected AI (Claude or Gemini) writes the script in one request. You can see it in the project afterwards.</p>
            </>
          )}
          <StoryMedia items={storyMedia} onChange={setStoryMedia} lines={story.own ? scriptLines(story.script) : []} />
          {mediaUploading && <p className="text-xs text-ink-400">Uploading your images and clips…</p>}
        </div>
      )}
      {projectMode !== "story" && (<>
      <div className="mb-5 inline-flex rounded-full border border-line bg-cream-50 p-1">
        {[
          { k: "upload", label: "Upload file", Icon: UploadIcon },
          { k: "link", label: "Paste link", Icon: LinkIcon },
        ].map(({ k, label, Icon }) => (
          <button
            type="button"
            key={k}
            onClick={() => setMode(k)}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition ${
              mode === k ? "bg-ink text-cream-50 shadow-soft" : "text-ink-500 hover:text-ink"
            }`}
          >
            <Icon width="16" height="16" /> {label}
          </button>
        ))}
      </div>

      {mode === "upload" ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pickFile(e.dataTransfer.files?.[0]); }}
          className={`flex w-full flex-col items-center justify-center gap-3 rounded-xl2 border-2 border-dashed px-6 py-11 text-center transition ${
            drag ? "scale-[1.01] border-clay bg-clay-100/60" : preset?.look && !file ? "border-clay/50 bg-clay-100/30 ring-4 ring-clay/10 hover:border-clay" : "border-line bg-cream-50 hover:border-clay-300"
          }`}
        >
          <span className={`grid h-12 w-12 place-items-center rounded-full bg-clay-100 text-clay ${drag ? "animate-bounce" : ""}`}>
            {file ? <FilmIcon width="22" height="22" /> : <UploadIcon width="22" height="22" />}
          </span>
          {file ? (
            <span className="max-w-full truncate text-sm font-medium text-ink">
              {file.name} <span className="text-ink-400">· {fmtSize(file.size)}</span>
            </span>
          ) : (
            <span className="text-sm text-ink-500">
              <span className="font-semibold text-ink">Drop a video</span> or click to browse
            </span>
          )}
          <span className={`text-xs ${fileError ? "font-medium text-magenta" : "text-ink-400"}`}>
            {fileError || `MP4, MOV, MKV, WEBM, or audio (MP3/WAV/M4A) · up to ${maxMb >= 1024 ? `${(maxMb / 1024).toFixed(0)} GB` : `${maxMb} MB`}`}
          </span>
          <input ref={inputRef} type="file" accept="video/*,audio/*,.mkv" className="hidden"
            onChange={(e) => pickFile(e.target.files?.[0])} />
        </button>
      ) : (
        <div>
          <div className="flex items-center gap-3 rounded-xl2 border border-line bg-cream-50 px-4 py-3.5 focus-within:border-clay-300">
            <LinkIcon width="18" height="18" className="shrink-0 text-ink-400" />
            <input
              value={url}
              onChange={(e) => { setUrl(e.target.value); keyRef.current = null; }}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder="Paste a YouTube or video URL"
              className="w-full bg-transparent text-sm text-ink placeholder:text-ink-400 focus:outline-none"
            />
          </div>
          {preset?.reference && sameLink(url, preset.reference) && (
            <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-honey/10 px-3 py-2 text-xs text-ink-600">
              <InfoIcon width="13" height="13" className="mt-0.5 shrink-0 text-[#b86e00]" />
              This is the video you broke down. It already has this look, so you'd get the same video back. Film your own video from the shot list and add that here.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold text-ink-500">Download quality</span>
            {QUALITIES.map(([q, label, hint]) => (
              <button key={q} type="button" title={hint} onClick={() => setQuality(q)}
                className={`chip ${quality === q ? "chip-on" : "chip-off"}`}>{label}</button>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-400">
            {QUALITIES.find(([q]) => q === quality)?.[2]} Only use links you have the rights to.
          </p>
          {Number(quality) < 1080 && ["smart", "split", "auto"].includes(reframe) && (
            <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-honey/10 px-3 py-2 text-xs text-ink-600">
              <InfoIcon width="13" height="13" className="mt-0.5 shrink-0 text-[#b86e00]" />
              Smart framing zooms into faces, so lower quality can look soft. Pick 1080p for the sharpest clips.
            </p>
          )}
        </div>
      )}

      </>)}
      </div>
      {wide && !hasInput && <HowPanel mode={projectMode} look={preset?.look ? preset : null} />}
      </div>
      {!hasInput && !wide && (
        <p className="mt-5 flex items-center justify-center gap-2 text-center text-sm text-ink-400">
          {projectMode === "story" ? (story.own ? "Paste your script above" : "Write your topic above") : mode === "upload" ? "Choose a video above" : "Paste a link above"} to {projectMode === "story" ? "set up your story video: style, length and narrator." : projectMode === "recap" ? "set up your recap: style, length and narrator voice." : "set up your clips: layout, captions, length and more."}
        </p>
      )}

      {twoCol && actions}
      </div>
      {hasInput && (<>
      <div className={twoCol ? "grid content-start gap-5" : "mt-6 grid gap-5"}>

        {projectMode === "parts" && (
          <div className="grid animate-fade-up gap-4 rounded-xl2 border border-line bg-cream-50 p-4">
            <Field label="Length of each part">
              {PART_PRESETS.map(([k, label, , , hint]) => (
                <Chip key={k} active={partPreset === k} onClick={() => setPartPreset(k)} title={hint}>
                  {label}{k !== "custom" && <span className="ml-1 font-normal opacity-70">{hint}</span>}
                </Chip>
              ))}
            </Field>
            {partPreset === "custom" && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-ink-600">
                <span className="relative">
                  <input type="number" min={0} max={180} value={customMin} onChange={(e) => setCustomMin(e.target.value)} className="input w-24 pr-11 tabular-nums" aria-label="Minutes per part" />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-400">min</span>
                </span>
                <span className="relative">
                  <input type="number" min={0} max={59} value={customSec} onChange={(e) => setCustomSec(e.target.value)} className="input w-24 pr-9 tabular-nums" aria-label="Seconds per part" />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-400">sec</span>
                </span>
                <span className="text-xs text-ink-400">per part ({mmss(partTarget.len)})</span>
              </div>
            )}
            <div className="rounded-xl border border-clay/20 bg-white p-3.5">
              {plan ? (
                <>
                  <p className="text-sm text-ink-600">
                    Your <b className="text-ink">{mmss(duration)}</b> video becomes{" "}
                    <b className="text-clay-600">{plan.n} part{plan.n === 1 ? "" : "s"}</b> of about <b className="text-ink">{mmss(plan.each)}</b>, each cut at a natural pause.
                  </p>
                  <div className="mt-3 flex gap-1" aria-hidden="true">
                    {Array.from({ length: Math.min(plan.n, 24) }, (_, i) => (
                      <span key={i} className="grid h-7 flex-1 place-items-center rounded-md bg-clay text-[10px] font-extrabold text-white">{plan.n <= 12 ? i + 1 : ""}</span>
                    ))}
                  </div>
                  {suggestions.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-ink-500">Or split into:</span>
                      {suggestions.map(({ n: k, each }) => (
                        <button key={k} type="button" onClick={() => applySplit(k)}
                          className={`rounded-full border px-2.5 py-1 text-xs font-bold transition ${plan.n === k ? "border-clay bg-clay text-white" : "border-line bg-cream-50 text-ink-600 hover:border-clay-300"}`}>
                          {k} parts <span className="font-medium opacity-75">· {mmss(each)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-ink-500">
                  {mode === "link"
                    ? "We'll balance the parts once the video is fetched, so none ends up as a tiny leftover."
                    : "Choose a video and we'll show exactly how it splits."}
                </p>
              )}
            </div>
            <Toggle on={partLabel} onChange={setPartLabel} label="Part number on each video" hint={"Shows \u201cPart 1 of 4\u201d instead of a hook. Off is better for Shorts: viewers from the feed swipe away from Part 5. The part number still goes in the post title"} />
          </div>
        )}

        {projectMode === "story" && (
          <div className="grid animate-fade-up gap-4 rounded-xl2 border border-line bg-cream-50 p-4">
            {!story.own && (
              <>
                <Field label="Style">
                  {STORY_STYLES.map(([k, label, hint]) => <Chip key={k} active={story.style === k} onClick={() => setSt({ style: k })} title={hint}>{label}</Chip>)}
                </Field>
                <p className="-mt-2 text-xs text-ink-400">{STORY_STYLES.find(([k]) => k === story.style)?.[2]}</p>
                <Field label="Length">
                  {STORY_LENGTHS.map(([m, label]) => <Chip key={m} active={story.minutes === m} onClick={() => setSt({ minutes: m })}>{label}</Chip>)}
                </Field>
              </>
            )}
            <Field label="Language">
              {Object.keys(LANG_VOICES).map((l) => <Chip key={l} active={story.language === l} onClick={() => setSt({ language: l, voice: LANG_VOICES[l][0][0] })}>{l}</Chip>)}
            </Field>
            <Field label="Narrator voice">
              <select value={story.voice} onChange={(e) => setSt({ voice: e.target.value })} className="input w-full sm:w-auto">
                <optgroup label="RinDrow narrators (free)">
                  {LANG_VOICES[story.language].map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </optgroup>
                {elVoices.length > 0 && <optgroup label="Your ElevenLabs voices">
                  {elVoices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.detail ? `: ${v.detail}` : ""}</option>)}
                </optgroup>}
              </select>
              <VoicePreview voice={story.voice} voices={elVoices} />
            </Field>
            <p className="text-xs text-ink-400">
              {workspace && !workspace.broll
                ? "Stock footage isn't set up on this RinDrow yet, so scenes show plain cards behind the captions."
                : "Each scene gets stock footage from Pexels or Pixabay, a new shot about every 3 seconds, with word-by-word captions and headings for key points."}
            </p>
          </div>
        )}

        {projectMode === "recap" && (
          <div className="grid animate-fade-up gap-4 rounded-xl2 border border-line bg-cream-50 p-4">
            <Field label="Style">
              {RECAP_STYLES.map(([k, label, hint]) => <Chip key={k} active={recapStyle === k} onClick={() => setRecapStyle(k)} title={hint}>{label}</Chip>)}
            </Field>
            <p className="-mt-2 text-xs text-ink-400">{RECAP_STYLES.find(([k]) => k === recapStyle)?.[2]}</p>
            <Field label="Recap length">
              {[3, 5, 10, 15].map((m) => <Chip key={m} active={recapMinutes === m} onClick={() => setRecapMinutes(m)}>{m} min</Chip>)}
            </Field>
            <Field label="Narrator voice">
              <select value={recapVoice} onChange={(e) => setRecapVoice(e.target.value)} className="input w-full sm:w-auto">
                <optgroup label="RinDrow narrators (free)">
                  {RECAP_VOICES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </optgroup>
                {elVoices.length > 0 && <optgroup label="Your ElevenLabs voices">
                  {elVoices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.detail ? `: ${v.detail}` : ""}</option>)}
                </optgroup>}
              </select>
              <VoicePreview voice={recapVoice} voices={elVoices} />
              {!elVoices.length && <p className="w-full text-xs text-ink-400">Want ElevenLabs voices? Add your own ElevenLabs key in <a href="#/settings" className="font-semibold text-clay-600 hover:underline">Settings</a>.</p>}
            </Field>
            <Field label="Shorts from the recap">
              {[[0, "Off"], [60, "60 s parts"], [90, "90 s parts"], [180, "3 min parts"]].map(([v, label]) => (
                <Chip key={v} active={autoShorts === v} onClick={() => setAutoShorts(v)}>{label}</Chip>
              ))}
            </Field>
            <p className="-mt-2 text-xs text-ink-400">
              {autoShorts
                ? `When the recap is ready, RinDrow also cuts it into vertical ${autoShorts === 180 ? "3 minute" : `${autoShorts} second`} parts with captions, each opening on its own hook, as a new project you can schedule as a series. Uses credits for the recap's length.`
                : "The recap comes out as one video in the format below. Turn this on to also get vertical Shorts from it automatically."}
            </p>
            <Field label="Commentary">
              <Chip active={recapStrength === "standard"} onClick={() => setRecapStrength("standard")}>Standard</Chip>
              <Chip active={recapStrength === "strong"} onClick={() => setRecapStrength("strong")}>Strong commentary</Chip>
              <Chip active={recapStrength === "commentary"} onClick={() => setRecapStrength("commentary")}>Commentary (for channels that earn)</Chip>
            </Field>
            <p className="-mt-2 text-xs text-ink-400">
              {recapStrength === "commentary"
                ? "Analysis first: the narrator explains why scenes matter, themes and what most people miss. Film stays under a fifth of the video in pieces of 2 seconds or less; the rest is stock footage or cards with each key point. No film moments play out loud. The best choice for a channel that should earn from ads, though owners can still claim the film parts."
                : recapStrength === "strong"
                ? "More of your voice, less of the film: the narrator explains and gives opinions, film clips stay under 2.5 s and at most two lines of dialogue are quoted. Best when you plan to post on YouTube."
                : "A balanced recap with up to six short moments from the film. Film and TV owners usually claim recaps like this."}
            </p>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-600">
              <input type="checkbox" checked={!recapSpoilers} onChange={(e) => setRecapSpoilers(!e.target.checked)} className="h-4 w-4 accent-[#6c47ff]" />
              No spoilers: stop before the ending with a teaser
            </label>
            <Field label="Anything to add? (optional)">
              <input value={recapNotes} onChange={(e) => setRecapNotes(e.target.value.slice(0, 300))} className="input w-full"
                placeholder="e.g. focus on the villain, keep it short and punchy" />
            </Field>
            <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-honey/10 px-3 py-2.5 text-xs text-ink-600">
              <input type="checkbox" checked={recapRights} onChange={(e) => setRecapRights(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#6c47ff]" />
              <span>
                <b className="text-ink">I have the right to use this video:</b> it's my own, licensed, public domain, or I'm reviewing and commenting on it.
                We add a source credit to the description. Recaps are for you to download and post yourself, and claims can still happen on some platforms.
              </span>
            </label>
            <p className="flex items-start gap-1.5 text-xs text-ink-400">
              <InfoIcon width="13" height="13" className="mt-0.5 shrink-0" />
              The script is written by your connected AI (one request). The voiceover is made by RinDrow. A recap takes a while to make: about as long as the recap itself, plus the transcription.
            </p>
          </div>
        )}

        {(<>
        {projectMode === "recap" && <p className="text-xs font-bold uppercase tracking-wider text-ink-400">How the recap looks</p>}
        {projectMode === "clips" && (
          <div className="rounded-xl2 border border-line bg-cream-50 p-4">
            {!clone.open ? (
              <button type="button" onClick={() => setClone((c) => ({ ...c, open: true }))} className="text-sm font-semibold text-clay-600 hover:underline">
                Copy the look of a Short you like
              </button>
            ) : (
              <div className="grid gap-2">
                <p className="text-sm font-semibold text-ink">Copy a look</p>
                <p className="text-xs text-ink-400">Paste a link to a Short, Reel or TikTok. <b className="text-ink-600">Copy the look</b> matches its captions, layout and pace with RinDrow's own styles (about a minute). <b className="text-ink-600">Break it down</b> also goes shot by shot (what each shot does and why it works) and, with your topic, writes an original shot list in the same rhythm (videos up to 3 minutes, a couple of minutes). Both use one request to your connected AI.</p>
                <input className="input min-w-0" value={clone.url} onChange={(e) => setClone((c) => ({ ...c, url: e.target.value }))} placeholder="https://..." aria-label="Link to a video whose look you like" />
                <input className="input min-w-0" value={clone.topic} maxLength={200} onChange={(e) => setClone((c) => ({ ...c, topic: e.target.value }))}
                  placeholder="Your video's topic, for the shot list (optional), e.g. how I make sourdough" aria-label="Your video's topic" />
                <div className="flex flex-wrap gap-2">
                  {[[false, "Copy the look", "Looking..."], [true, "Break it down", "Breaking it down..."]].map(([full, label, busyLabel]) => (
                    <button key={label} type="button" className={full ? "btn-ghost px-4 py-2 text-sm" : "btn-primary px-4 py-2 text-sm"} disabled={!!clone.busy || !normalizeLink(clone.url)} onClick={async () => {
                      setClone((c) => ({ ...c, busy: full ? "full" : "look", error: null }));
                      try {
                        const r = await api.styleClone(normalizeLink(clone.url), full ? { breakdown: true, topic: clone.topic.trim() } : {});
                        setCaptionStyle(r.captionStyle); setBurnCaptions(r.burnCaptions !== false);
                        setCapPlace({ y: r.captionY ?? null, animation: r.captionAnimation ?? null });
                        setHookTitle(!!r.hookTitle); setProgressBar(!!r.progressBar); setAspect(r.aspect || aspect);
                        if (r.reframe && r.reframe !== "auto") setReframe(r.reframe);
                        if (INTENSITIES[r.intensity]) setIntensity(r.intensity);
                        if (r.broll && workspace?.broll) setBroll(r.broll);
                        setClone((c) => ({ ...c, busy: null, result: r }));
                      } catch (e) { setClone((c) => ({ ...c, busy: null, error: e.message })); }
                    }}>{clone.busy === (full ? "full" : "look") && <Spinner width="15" height="15" />} {clone.busy === (full ? "full" : "look") ? busyLabel : label}</button>
                  ))}
                </div>
                {clone.error && <p className="text-xs text-magenta">{clone.error}</p>}
                {clone.result && (
                  <p className="text-xs leading-relaxed text-ink-600"><b className="text-ink">Copied.</b> {clone.result.summary} Set to {STYLE_LOOKS[clone.result.captionStyle]?.label || clone.result.captionStyle} captions, {clone.result.aspect}, {INTENSITIES[clone.result.intensity]?.label} editing ({clone.result.cutsPerMin ? `${clone.result.cutsPerMin} cuts a minute` : "no cuts"}){clone.result.progressBar ? ", progress bar" : ""}{clone.result.hookTitle ? ", title card" : ""}{clone.result.broll && workspace?.broll ? `, ${clone.result.broll} B-roll` : ""}. Change anything below.</p>
                )}
                {clone.result?.breakdown && <StyleBreakdown breakdown={clone.result.breakdown} shotList={clone.result.shotList} />}
              </div>
            )}
          </div>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={projectMode === "recap" ? "Format" : "Aspect ratio"}>
            {ASPECTS.filter((a) => projectMode !== "story" || a !== "original").map((a) => <Chip key={a} active={aspect === a} onClick={() => setAspect(a)}
              title={a === "original" ? "The video's own shape, whole frame: no crop or zoom" : undefined}>{a === "original" ? "Original" : a}</Chip>)}
          </Field>
          {projectMode === "recap" && (
            <p className="self-end text-xs text-ink-400">
              {aspect === "original" ? "The film's own shape, whole frame: best for YouTube."
                : aspect === "9:16" ? `Vertical, following the action.${recapMinutes > 3 ? " Over 3 minutes, YouTube treats it as a regular video, not a Short: use Shorts from the recap for those." : ""}`
                : `${aspect}, following the action.`}
            </p>
          )}
          {projectMode === "clips" && (
            <div>
              <Field label="Clips">
                {COUNTS.map((c) => <Chip key={c} active={n === c && !customN} onClick={() => { setN(c); setCustomN(false); }}>{c}</Chip>)}
                <Chip active={customN} onClick={() => setCustomN(true)}>Custom</Chip>
              </Field>
              {customN && (
                <div className="mt-2.5 flex animate-fade-up items-center gap-2">
                  <input type="number" min={1} max={50} value={n} onChange={(e) => setN(Math.max(1, Math.min(50, parseInt(e.target.value, 10) || 1)))}
                    className="input w-24 tabular-nums" aria-label="Number of clips" />
                  <span className="text-xs text-ink-400">up to 50{n > 20 ? " · more clips take longer, and some may be extra picks" : ""}</span>
                </div>
              )}
            </div>
          )}
        </div>
        {projectMode === "clips" && <div>
          <Field label="Clip length">
            {LENGTHS.map(([k, label, lo, hi]) => (
              <Chip key={k} active={lengthMode === k} onClick={() => setLengthMode(k)}
                title={lo ? `${lo} to ${hi} seconds` : k === "auto" ? "15 to 90 seconds, shorter when the video has little talking" : "Pick exact seconds"}>
                {label}{lo ? <span className="ml-1 font-normal opacity-70">{lo}-{hi}s</span> : null}
              </Chip>
            ))}
          </Field>
          {lengthMode === "custom" && (
            <div className="mt-3 flex animate-fade-up flex-wrap items-center gap-2 text-sm text-ink-600">
              <span className="font-semibold">From</span>
              <span className="relative">
                <input type="number" min={5} max={175} value={minLen} onChange={(e) => setMinLen(e.target.value)}
                  className="input w-24 pr-8 tabular-nums" aria-label="Shortest clip in seconds" />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-400">s</span>
              </span>
              <span className="font-semibold">to</span>
              <span className="relative">
                <input type="number" min={8} max={180} value={maxLen} onChange={(e) => setMaxLen(e.target.value)}
                  className="input w-24 pr-8 tabular-nums" aria-label="Longest clip in seconds" />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-400">s</span>
              </span>
              <span className="text-xs text-ink-400">({mmss(lengthBand.minLen)} to {mmss(lengthBand.maxLen)} per clip, up to 3 minutes)</span>
            </div>
          )}
        </div>}
        {projectMode === "clips" && <div>
          <Field label="Edit intensity">
            {INTENSITIES.map((l) => <Chip key={l.id} active={intensity === l.id} onClick={() => setIntensity(l.id)} title={l.hint}>{l.label}</Chip>)}
            {intensity === null && <Chip active onClick={() => setMore(true)} title="You changed the editing switches under Effects">Custom</Chip>}
          </Field>
          <p className="mt-1.5 text-xs text-ink-400">
            {intensity === null ? "Your own mix of editing switches. See Effects & AI options." : INTENSITIES[intensity].hint}
            {intensity === 3 && aspect === "original" ? " Punch-ins are skipped in Original shape, which keeps the whole frame." : ""}
          </p>
        </div>}
        <Field label="Brand kit">
          <Chip active={brandKitId === "none"} onClick={() => setBrandKitId("none")}>None</Chip>
          {kits.map((k) => (
            <Chip key={k.id} active={brandKitId === k.id} onClick={() => setBrandKitId(k.id)}>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full" style={{ background: k.config.highlightColor || "#FFA41B" }} />{k.name}
              </span>
            </Chip>
          ))}
          {user ? (
            <a href="#/brand" className="chip chip-off">{kits.length ? "Edit kits" : "+ Create a brand kit"}</a>
          ) : (
            <button type="button" className="chip chip-off inline-flex items-center gap-1" onClick={() => requireAccount("Create a free account to save your brand kit").catch(() => {})}>
              <LockIcon width="12" height="12" /> Your brand kit
            </button>
          )}
        </Field>
        <Field label="Caption style">
          {STYLES.map(([id, label]) => (
            <span key={id} onMouseEnter={() => setHoverStyle(id)} onMouseLeave={() => setHoverStyle(null)}>
              <Chip active={captionStyle === id} onClick={() => { setCaptionStyle(id); setMore(true); }} title={STYLE_LOOKS[id]?.desc}>{label}</Chip>
            </span>
          ))}
        </Field>
        <Field label="Caption size">
          {CAPTION_SIZES.map(([id, label]) => <Chip key={id} active={captionSize === id} onClick={() => setCaptionSize(id)}>{label}</Chip>)}
        </Field>
        <div className="-mt-2 flex items-center gap-3 rounded-xl2 border border-line bg-cream-50 p-3">
          <CaptionPreview styleId={hoverStyle || captionStyle} animation={capPlace.animation} y={capPlace.y} textSize={captionSize} />
          <p className="text-sm text-ink-600">
            <b className="text-ink">{STYLE_LOOKS[hoverStyle || captionStyle]?.label}</b>
            {hoverStyle && hoverStyle !== captionStyle ? <span className="text-ink-400"> (preview)</span> : null}
            <br /><span className="text-ink-500">{STYLE_LOOKS[hoverStyle || captionStyle]?.desc}</span>
            <br /><span className="text-xs text-ink-400">Hover a style to preview it. Fine-tune position and animation under Effects &amp; AI options.</span>
          </p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Subtitles</span>
              <Toggle on={burnCaptions} onChange={setBurnCaptions} label="" />
            </div>
            <p className="text-xs text-ink-400">{burnCaptions ? "Captions are burned into the video." : "No captions burned in (subtitle files still included)."}</p>
          </div>
        </div>
        <div className={`grid gap-5 sm:grid-cols-2 ${burnCaptions ? "" : "pointer-events-none opacity-50"}`}>
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Spoken language</p>
            <LanguageSelect value={speechLang} onChange={setSpeechLang} languages={health?.languages} originalLabel="Detect automatically" className="w-full" />
            <p className="mt-1.5 text-xs text-ink-400">Captions are written in this language. Pick it if detection gets it wrong.</p>
          </div>
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">
              Translate captions to {health && !health.llm && <span className="normal-case tracking-normal">(currently unavailable)</span>}
            </p>
            <LanguageSelect value={captionLang} onChange={setCaptionLang} languages={health?.languages} disabled={health && !health.llm}
              originalLabel="No translation" className="w-full" />
            <p className="mt-1.5 text-xs text-ink-400">Burns captions in another language, translated by AI. Subtitle files in any language are also available per clip.</p>
          </div>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          {/* With smart framing, its options need the whole row (no empty half on the right). */}
          <Field label="Framing" className={reframe === "smart" ? "sm:col-span-2" : ""}>
            {FRAMING.map(([id, label, hint]) => (
              <Chip key={id} title={hint} active={reframe === id} onClick={() => setReframe(id)}>{label}</Chip>
            ))}
            {reframe === "smart" && (
              <div className="mt-3 grid w-full gap-4 rounded-xl border border-line bg-cream-50 p-3 sm:p-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <div className="space-y-2">
                <p className="text-xs font-bold text-ink-500">Layouts</p>
                <div className="flex flex-wrap gap-1.5">
                  {SMART_LAYOUTS.map(([id, label, hint]) => (
                    <Chip key={id} title={hint} active={layoutLock === id} onClick={() => setLayoutLock(id)}>{label}</Chip>
                  ))}
                </div>
                <p className="text-xs text-ink-400">{SMART_LAYOUTS.find(([id]) => id === layoutLock)?.[2]}</p>
                {layoutLock !== "auto" && (
                  <label className="flex items-center gap-2 pt-1 text-xs font-semibold text-ink-600">
                    <input type="checkbox" checked={layoutStay} onChange={(e) => setLayoutStay(e.target.checked)} className="h-4 w-4 accent-[#6C47FF]" />
                    Stay on this layout
                    <span className="font-normal text-ink-400">{layoutStay ? "Used wherever it fits." : "Off: we prefer it, and still switch when another layout plays better."}</span>
                  </label>
                )}
                </div>
                <div className="space-y-2 lg:border-l lg:border-line lg:pl-4">
                <p className="text-xs font-bold text-ink-500">Between panels</p>
                <div className="flex flex-wrap gap-1.5">
                  {[["none", "Seamless"], ["line", "Thin line"], ["gap", "Gap"]].map(([id, label]) => (
                    <Chip key={id} active={borders === id} onClick={() => setBorders(id)}>{label}</Chip>
                  ))}
                </div>
                <p className="text-xs text-ink-400">{{ none: "Panels meet edge to edge.", line: "A thin divider between panels.", gap: "A small gap shows the background." }[borders]}</p>
                </div>
              </div>
            )}
          </Field>
          <Field label="Transcription">
            {[["base", "Flash"], ["small", "Pro"], ["large-v3-turbo", "Max"]].map(([m, label]) => {
              const allowed = !user || allowedModels.includes(m);
              return (
                <Chip key={m} active={model === m} title={allowed ? undefined : "Upgrade your plan to use this model"}
                  onClick={() => (allowed ? setModel(m) : null)}>
                  <span className={`inline-flex items-center gap-1 ${allowed ? "" : "opacity-50"}`}>{label}{!allowed && <LockIcon width="12" height="12" />}</span>
                </Chip>
              );
            })}
          </Field>
        </div>

        <button type="button" onClick={() => setMore((v) => !v)} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink">
          <ChevronDown width="16" height="16" className={`transition ${more ? "rotate-180" : ""}`} /> Effects & AI options
        </button>
        {more && (
          <div className="grid animate-fade-up gap-5 rounded-xl2 border border-line bg-cream-50 p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Toggle on={hookTitle} onChange={setHookTitle} label="Hook title card" hint="Animated title over the first seconds (needs AI titles)" />
              <Toggle on={progressBar} onChange={setProgressBar} label="Progress bar" hint="Retention bar along the bottom edge" />
              <Toggle on={fadeOut && !loopEnd} onChange={(v) => { setFadeOut(v); if (v) setLoopEnd(false); }} label="Fade out ending" hint="Soft picture + sound fade so clips never end on a hard cut" />
              <Toggle on={loopEnd} onChange={(v) => { setLoopEnd(v); if (v) setFadeOut(false); }} label="Loop ending" hint="The last moment blends into the first frame, so replays on TikTok, Reels and Shorts feel seamless. Replaces the fade out" />
              {!["recap", "story"].includes(projectMode) && <Toggle on={trimSilence} onChange={setTrimSilence} label="Trim dead air" hint="Start on the first word, end on the last. No awkward silence" />}
              <Toggle on={denoise} onChange={setDenoise} label="Reduce background noise" hint="Cleans hum, hiss and room noise from the voice" />
              <Toggle on={mirror} onChange={setMirror} label="Mirror video" hint="Flips the picture left to right. Captions and your watermark stay readable" />
              {!["recap", "story"].includes(projectMode) && <Toggle on={coldOpen} onChange={setColdOpen} label="Hook opener" hint="Each clip opens on its most gripping line, then plays from the start. Viewers decide in the first 3 seconds. With an AI key, the AI picks the line and writes the hook title" />}
              {!["recap", "story"].includes(projectMode) && <Toggle on={pace} onChange={setPace} label="Pace tightener" hint={'Cuts um, uh and stutters like "I I think" and trims dead air between sentences. Laughs, reactions and music stay'} />}
              {!["recap", "story"].includes(projectMode) && <Toggle on={smartCuts} onChange={setSmartCuts} label="Smart cuts" hint="Tightens pauses inside each clip: empty ones are cut, slow ones with something to see are sped up, and strong moments (reactions, laughs, action) stay" />}
              <Toggle on={maxEdit} onChange={setMaxEdit} label="Max edit" hint="High-energy recap style: the picture punches in on every other line and cuts back, like top commentary channels" />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-ink-500">Colour look</span>
                {[["", "As shot"], ["cinematic", "Cinematic"], ["vivid", "Vivid"], ["moody", "Moody"], ["warm", "Warm"]].map(([id, label]) => (
                  <Chip key={id || "none"} active={grade === id} onClick={() => setGrade(id)}>{label}</Chip>
                ))}
              </div>
              <MusicField value={music ?? (projectMode === "story" ? "auto" : "off")} onChange={setMusic} tracks={tracks} mode={projectMode} />
              {!["recap", "story"].includes(projectMode) && (
                <div className="grid gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs font-semibold text-ink-500">B-roll</span>
                    {[["off", "Off"], ["light", "Light"], ["more", "More"]].map(([id, label]) => (
                      <Chip key={id} active={broll === id} onClick={() => setBroll(id)} disabled={id !== "off" && workspace && !workspace.broll}>{label}</Chip>
                    ))}
                  </div>
                  <p className="text-xs text-ink-400">
                    {workspace && !workspace.broll
                      ? "Stock footage isn't set up on this RinDrow yet."
                      : broll === "off"
                        ? "Short stock-footage cutaways over what the speaker is talking about. Your voice and captions carry on over them."
                        : `About one cutaway every ${broll === "more" ? 9 : 20} seconds, never over the hook. Swap or remove any of them in the clip editor.`}
                  </p>
                </div>
              )}
              <Toggle on={aiCaptions} onChange={setAiCaptions} label="AI caption check" hint="Your connected AI fixes misheard names, slang and spelling in the captions. Timing stays exact; your own edits always win" />
              <Toggle on={cleanMetadata} onChange={setCleanMetadata} label="Clean metadata" hint="Removes device, location, date, encoder and tag info from every export, and writes the clip's title in its place" />
              <div className="grid gap-1 sm:col-span-2">
                <label className="text-xs font-semibold text-ink-500" htmlFor="rf-creator">Creator name in the file</label>
                <input id="rf-creator" className="input" maxLength={80} value={creator} placeholder="e.g. your channel name"
                  onChange={(e) => { setCreator(e.target.value); localStorage.setItem("rf_creator", e.target.value.slice(0, 80)); }} />
                <p className="text-xs text-ink-400">Written into each video as its artist and author, so the file says who made it. Recaps also credit the film they review.</p>
              </div>
              <Toggle on={burnCaptions} onChange={setBurnCaptions} label="Burn in captions" hint="Off gives a clean video; subtitle files are still included" />
              <Toggle on={normalizeAudio} onChange={setNormalizeAudio} label="Even out loudness" hint="Matches the volume TikTok, Reels and Shorts expect" />
            </div>
            <CaptionPlacement value={capPlace} onChange={setCapPlace} styleId={captionStyle} previewStyle={hoverStyle} captions={burnCaptions} />
            <div>
              <label className="label">Words to get right</label>
              <input className="input" maxLength={300} value={vocabulary} onChange={(e) => setVocabulary(e.target.value)}
                placeholder="Names, brands, slang: e.g. RinDrow, Makiyejon, jollof" />
              <p className="mt-1.5 text-xs text-ink-400">Helps captions spell names and unusual words correctly. You can also fix any word later in a clip's Edit tab.</p>
            </div>
            <SoundPicker value={sfx} onChange={setSfx} />
            {workspace?.freeWatermark && !["creator", "pro"].includes(user?.plan) ? (
              <div className="rounded-xl2 border border-line bg-cream-50 p-4 text-sm text-ink-600">
                <p className="label">Watermark</p>
                Free plan clips include the RinDrow watermark. <a href="#/billing" className="font-semibold text-clay-600 hover:underline">Upgrade</a> to use your own logo or remove it.
              </div>
            ) : (
              <WatermarkPicker value={wm} onChange={setWm} />
            )}
            {projectMode !== "recap" && (
            <div>
              <div>
                <label className="label flex items-center gap-1.5">
                  <CpuIcon width="12" height="12" className="text-clay" /> AI brief {health && !health.llm && <span className="normal-case tracking-normal text-ink-400">(currently unavailable)</span>}
                </label>
                <input className="input" maxLength={500} value={instruction} onChange={(e) => setInstruction(e.target.value)}
                  placeholder="e.g. funny moments, money advice" disabled={health && !health.llm} />
              </div>
            </div>
            )}
          </div>
        )}
        </>)}
      </div>

      {!twoCol && actions}
      </>)}
      </div>
    </div>
  );
}
