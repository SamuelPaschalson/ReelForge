import { useEffect, useMemo, useRef, useState } from "react";
import { UploadIcon, LinkIcon, ArrowRight, Spinner, FilmIcon, SparkIcon, ChevronDown, XIcon, LockIcon } from "./Icons.jsx";
import { createProject, newIdempotencyKey, useHealth } from "../api.js";
import { useAuth } from "../auth.js";
import { navigate } from "../router.js";

const ASPECTS = ["9:16", "4:5", "1:1", "16:9"];
const COUNTS = [4, 6, 8, 10, 12];  // presets may use any of these
const STYLES = [
  ["bold_center", "Bold pop"],
  ["karaoke", "Karaoke"],
  ["clean_lower", "Clean lower"],
  ["boxed", "Boxed"],
];
const FRAMING = [
  ["auto", "Auto", "Tracks faces; keeps the whole frame for screen recordings"],
  ["crop", "Face crop", "Always crop to follow the speaker"],
  ["fit", "Fit + blur", "Whole frame over a blurred fill"],
];
const EXTS = [".mp4", ".mov", ".mkv", ".webm", ".m4v", ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"];

function Chip({ active, onClick, children, title }) {
  return (
    <button type="button" title={title} onClick={onClick} className={`chip ${active ? "chip-on" : "chip-off"}`}>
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

export default function Uploader({ onCreated, preset = null }) {
  const health = useHealth();
  const [mode, setMode] = useState("upload");
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState("");
  const [aspect, setAspect] = useState("9:16");
  const [captionStyle, setCaptionStyle] = useState("bold_center");
  const [model, setModel] = useState("base");
  const [n, setN] = useState(8);
  const [reframe, setReframe] = useState("auto");
  const [hookTitle, setHookTitle] = useState(true);
  const [progressBar, setProgressBar] = useState(false);
  const [watermark, setWatermark] = useState("");
  const [instruction, setInstruction] = useState("");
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
    if (preset.n) setN(preset.n);
    if (preset.reframe) setReframe(preset.reframe);
    if (preset.progressBar != null) setProgressBar(preset.progressBar);
    if (preset.instruction != null) setInstruction(preset.instruction);
    setMore(true);
  }, [preset]);

  const maxMb = health?.limits?.maxUploadMb || 2048;
  const fileError = useMemo(() => {
    if (!file) return null;
    const ext = `.${file.name.split(".").pop()}`.toLowerCase();
    if (!EXTS.includes(ext)) return `Unsupported file type (${ext}).`;
    if (file.size > maxMb * 1024 * 1024) return `File is ${fmtSize(file.size)}. The limit is ${maxMb} MB.`;
    return null;
  }, [file, maxMb]);

  const validUrl = /^https?:\/\/\S+\.\S+/i.test(url.trim());
  const { user } = useAuth();
  const allowedModels = user?.models || ["base"];
  useEffect(() => {
    if (user && !allowedModels.includes(model)) setModel(allowedModels[allowedModels.length - 1]);
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  const canSubmit = (mode === "upload" ? !!file && !fileError : validUrl) && !busy;

  function pickFile(f) {
    setFile(f || null);
    setError(null);
    keyRef.current = null; // a different file is a different request
  }

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    setUploadPct(mode === "upload" ? 0 : null);
    // Same key for every retry of THIS submission: a network blip + retry can
    // never create two jobs.
    keyRef.current ||= newIdempotencyKey();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const { id } = await createProject({
        file: mode === "upload" ? file : null,
        url: url.trim(),
        options: {
          aspect, captionStyle, model, n, reframe, hookTitle, progressBar,
          watermark: watermark.trim() || null,
          instruction: instruction.trim() || null,
        },
        idempotencyKey: keyRef.current,
        onProgress: setUploadPct,
        signal: controller.signal,
      });
      keyRef.current = null;
      onCreated(id);
    } catch (e) {
      if (e.status !== -1) setError(e.message);
    } finally {
      setBusy(false);
      setUploadPct(null);
      abortRef.current = null;
    }
  }

  return (
    <div className="card p-5 text-left sm:p-6">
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
            drag ? "scale-[1.01] border-clay bg-clay-100/60" : "border-line bg-cream-50 hover:border-clay-300"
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
          <p className="mt-2 text-xs text-ink-400">The server downloads the video. Only use links you have the rights to.</p>
        </div>
      )}

      <div className="mt-6 grid gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Aspect ratio">
            {ASPECTS.map((a) => <Chip key={a} active={aspect === a} onClick={() => setAspect(a)}>{a}</Chip>)}
          </Field>
          <Field label="Clips">
            {COUNTS.map((c) => <Chip key={c} active={n === c} onClick={() => setN(c)}>{c}</Chip>)}
          </Field>
        </div>
        <Field label="Caption style">
          {STYLES.map(([id, label]) => (
            <Chip key={id} active={captionStyle === id} onClick={() => setCaptionStyle(id)}>{label}</Chip>
          ))}
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Framing">
            {FRAMING.map(([id, label, hint]) => (
              <Chip key={id} title={hint} active={reframe === id} onClick={() => setReframe(id)}>{label}</Chip>
            ))}
          </Field>
          <Field label="Transcription">
            {[["base", "Flash"], ["small", "Pro"], ["medium", "Max"]].map(([m, label]) => {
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
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Watermark</label>
                <input className="input" maxLength={40} value={watermark} onChange={(e) => setWatermark(e.target.value)} placeholder="@yourhandle" />
              </div>
              <div>
                <label className="label flex items-center gap-1.5">
                  <SparkIcon width="12" height="12" className="text-clay" /> AI brief {health && !health.llm && <span className="normal-case tracking-normal text-ink-400">(needs an API key)</span>}
                </label>
                <input className="input" maxLength={500} value={instruction} onChange={(e) => setInstruction(e.target.value)}
                  placeholder="e.g. funny moments, money advice" disabled={health && !health.llm} />
              </div>
            </div>
          </div>
        )}
      </div>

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
        !user ? (
          <div className="mt-6 rounded-2xl border border-clay/20 bg-clay-100/40 p-4 text-center">
            <p className="text-sm font-semibold text-ink">Create a free account to generate clips</p>
            <p className="mt-1 text-xs text-ink-500">Your projects, clips and channels stay private to your account.</p>
            <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row">
              <button type="button" onClick={() => navigate("/signup")} className="btn-primary px-6 py-3 text-sm">Create free account <ArrowRight width="16" height="16" /></button>
              <button type="button" onClick={() => navigate("/login")} className="btn-ghost justify-center px-6 py-3">I have an account</button>
            </div>
          </div>
        ) :
        <button type="button" onClick={submit} disabled={!canSubmit} className="btn-primary mt-6 w-full text-[15px]">
          {busy ? <><Spinner width="18" height="18" /> Starting…</> : <>Generate clips <ArrowRight width="18" height="18" /></>}
        </button>
      )}
      <p className="mt-3 text-center text-xs text-ink-400">No account needed · runs on your machine · originals are never modified</p>
    </div>
  );
}
