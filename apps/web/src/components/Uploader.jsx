import { useEffect, useRef, useState } from "react";
import {
  UploadIcon, LinkIcon, ArrowRight, Spinner, FilmIcon, BoltIcon, LockIcon,
} from "./Icons.jsx";
import CaptionDesigner from "./CaptionDesigner.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import { listBrandKits } from "../api.js";

const ASPECTS = ["9:16", "4:5", "1:1", "16:9"];
const COUNTS = [6, 8, 10, 12];
const LANGUAGES = [
  ["", "Auto-detect"], ["en", "English"], ["es", "Spanish"], ["fr", "French"], ["de", "German"],
  ["pt", "Portuguese"], ["it", "Italian"], ["nl", "Dutch"], ["hi", "Hindi"], ["ja", "Japanese"],
  ["ko", "Korean"], ["zh", "Chinese"], ["ru", "Russian"], ["ar", "Arabic"], ["tr", "Turkish"],
  ["pl", "Polish"], ["id", "Indonesian"], ["uk", "Ukrainian"], ["vi", "Vietnamese"], ["sv", "Swedish"],
];
// Three tiers, each outperforming the last (maps to the engine's whisper model).
const MODELS = [
  { v: "base", label: "Flash", hint: "Fastest" },
  { v: "small", label: "Pro", hint: "Sharper" },
  { v: "medium", label: "Max", hint: "Best quality" },
];
// Which models each plan unlocks. `null` plan (anonymous) = everything.
const PLAN_MODELS = { free: ["base"], creator: ["base", "small"], pro: ["base", "small", "medium"] };
const allowedFor = (plan) => (plan ? PLAN_MODELS[plan] || PLAN_MODELS.free : null);

function Chip({ active, onClick, children }) {
  return (
    <button onClick={onClick} className={`chip ${active ? "chip-on" : "chip-off"}`}>
      {children}
    </button>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export default function Uploader({ onCreate, submitting, error, plan = null, onUpgrade }) {
  const [mode, setMode] = useState("upload");
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState("");
  const [aspect, setAspect] = useState("9:16");
  const [captionStyle, setCaptionStyle] = useState("bold_center");
  const [model, setModel] = useState("base");
  const [n, setN] = useState(8);
  const [language, setLanguage] = useState("");
  const [denoise, setDenoise] = useState(false);
  const [trimSilence, setTrimSilence] = useState(false);
  const [caption, setCaption] = useState(null);
  const [appliedPreset, setAppliedPreset] = useState(null);
  const [kits, setKits] = useState([]);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef(null);
  const { user } = useAuth();

  // Signed-in users can apply their saved brand kits.
  useEffect(() => {
    if (user) listBrandKits().then(setKits).catch(() => setKits([]));
    else setKits([]);
  }, [user]);

  const allowed = allowedFor(plan);
  // Keep the selected model within the plan's tier if the plan changes.
  useEffect(() => {
    if (allowed && !allowed.includes(model)) setModel(allowed[allowed.length - 1]);
  }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasInput = mode === "upload" ? !!file : /^https?:\/\//i.test(url);
  const canSubmit = hasInput && !submitting;

  function submit() {
    if (canSubmit) onCreate({ file: mode === "upload" ? file : null, url, aspect, captionStyle, model, n, caption, language, denoise, trimSilence });
  }
  function onDrop(e) {
    e.preventDefault(); setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f) { setMode("upload"); setFile(f); }
  }

  return (
    <div className="glass p-4 text-left sm:p-6">
      <div className="mb-4 inline-flex rounded-full border border-line bg-cream-50/80 p-1">
        {[
          { k: "upload", label: "Upload file", Icon: UploadIcon },
          { k: "link", label: "Paste link", Icon: LinkIcon },
        ].map(({ k, label, Icon }) => (
          <button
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
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={`flex w-full flex-col items-center justify-center gap-3 rounded-xl2 border-2 border-dashed px-6 py-12 text-center transition ${
            drag ? "border-clay bg-clay-100/60" : "border-line bg-cream-50/60 hover:border-clay-300"
          }`}
        >
          <span className="grid h-14 w-14 place-items-center rounded-full bg-clay-100 text-clay">
            {file ? <FilmIcon width="24" height="24" /> : <UploadIcon width="24" height="24" />}
          </span>
          {file ? (
            <span className="max-w-full truncate text-sm font-medium text-ink">{file.name}</span>
          ) : (
            <span className="text-[15px] text-ink-500">
              <span className="font-semibold text-ink">Drop a video</span> or click to browse
            </span>
          )}
          <span className="text-xs text-ink-400">MP4, MOV, MKV, WEBM · up to 2 GB</span>
          <input ref={inputRef} type="file" accept="video/*,.mkv" className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-xl2 border border-line bg-cream-50/70 px-4 py-4 focus-within:border-clay-300">
          <LinkIcon width="18" height="18" className="shrink-0 text-ink-400" />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste a YouTube or video URL"
            className="w-full bg-transparent text-[15px] text-ink placeholder:text-ink-400 focus:outline-none"
          />
        </div>
      )}

      {/* Controls stay hidden until there's something to work with. */}
      <div
        className="grid transition-all duration-500 ease-out"
        style={{ gridTemplateRows: hasInput ? "1fr" : "0fr", opacity: hasInput ? 1 : 0 }}
      >
        <div className="overflow-hidden">
          <div className="mt-6 grid gap-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Aspect ratio">
                {ASPECTS.map((a) => <Chip key={a} active={aspect === a} onClick={() => setAspect(a)}>{a}</Chip>)}
              </Field>
              <Field label="Clips">
                {COUNTS.map((c) => <Chip key={c} active={n === c} onClick={() => setN(c)}>{c}</Chip>)}
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Captions">
                <Chip active={captionStyle === "bold_center"} onClick={() => setCaptionStyle("bold_center")}>Bold center</Chip>
                <Chip active={captionStyle === "clean_lower"} onClick={() => setCaptionStyle("clean_lower")}>Clean lower</Chip>
              </Field>
              <Field label="Model">
                {MODELS.map((m) => {
                  const locked = allowed && !allowed.includes(m.v);
                  return (
                    <button
                      key={m.v}
                      onClick={() => (locked ? onUpgrade?.() : setModel(m.v))}
                      title={locked ? "Upgrade to unlock" : m.hint}
                      className={`chip ${model === m.v && !locked ? "chip-on" : "chip-off"} ${locked ? "opacity-70" : ""}`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {locked ? <LockIcon width="12" height="12" /> : m.v === "medium" && <BoltIcon width="12" height="12" />}
                        {m.label}
                      </span>
                    </button>
                  );
                })}
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Language">
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="rounded-lg border border-line bg-cream-50 px-3 py-1.5 text-sm text-ink focus:border-clay-300 focus:outline-none"
                >
                  {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="Enhance">
                <Chip active={denoise} onClick={() => setDenoise((v) => !v)}>Denoise</Chip>
                <Chip active={trimSilence} onClick={() => setTrimSilence((v) => !v)}>Trim silence</Chip>
              </Field>
            </div>
            {kits.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Brand kit</span>
                <select
                  onChange={(e) => {
                    const k = kits.find((x) => x.id === e.target.value);
                    setAppliedPreset(k ? { ...k.config } : null);
                  }}
                  className="rounded-lg border border-line bg-cream-50 px-2.5 py-1.5 text-sm text-ink focus:border-clay-300 focus:outline-none"
                >
                  <option value="">None</option>
                  {kits.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                </select>
              </div>
            )}
            <CaptionDesigner basePreset={captionStyle} preset={appliedPreset} onChange={setCaption} />
          </div>

          {error && (
            <p className="mt-5 rounded-xl border border-clay/30 bg-clay-100 px-4 py-3 text-sm text-clay-600">{error}</p>
          )}

          <button onClick={submit} disabled={!canSubmit} className="btn-primary mt-6 w-full text-[15px]">
            {submitting ? <><Spinner width="18" height="18" /> Starting…</> : <>Generate clips <ArrowRight width="18" height="18" /></>}
          </button>
          <p className="mt-3 text-center text-xs text-ink-400">No account needed · runs locally · your video stays private</p>
        </div>
      </div>

      {!hasInput && (
        <p className="mt-4 text-center text-xs text-ink-400">Add a video to choose aspect ratio, captions and model.</p>
      )}
    </div>
  );
}
