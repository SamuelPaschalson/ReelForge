import { useRef, useState } from "react";
import {
  UploadIcon, LinkIcon, ArrowRight, Spinner, FilmIcon,
} from "./Icons.jsx";

const ASPECTS = ["9:16", "4:5", "1:1", "16:9"];
const COUNTS = [6, 8, 10, 12];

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

export default function Uploader({ onCreate, submitting, error, compact = false }) {
  const [mode, setMode] = useState("upload");
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState("");
  const [aspect, setAspect] = useState("9:16");
  const [captionStyle, setCaptionStyle] = useState("bold_center");
  const [model, setModel] = useState("base");
  const [n, setN] = useState(8);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef(null);

  const canSubmit = (mode === "upload" ? !!file : /^https?:\/\//i.test(url)) && !submitting;

  function submit() {
    if (canSubmit) onCreate({ file: mode === "upload" ? file : null, url, aspect, captionStyle, model, n });
  }
  function onDrop(e) {
    e.preventDefault(); setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f) setFile(f);
  }

  return (
    <div className="card p-5 text-left sm:p-6">
      <div className="mb-5 inline-flex rounded-full border border-line bg-cream-50 p-1">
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
          className={`flex w-full flex-col items-center justify-center gap-3 rounded-xl2 border-2 border-dashed px-6 text-center transition ${
            compact ? "py-8" : "py-11"
          } ${drag ? "border-clay bg-clay-100/60" : "border-line bg-cream-50 hover:border-clay-300"}`}
        >
          <span className="grid h-12 w-12 place-items-center rounded-full bg-clay-100 text-clay">
            {file ? <FilmIcon width="22" height="22" /> : <UploadIcon width="22" height="22" />}
          </span>
          {file ? (
            <span className="max-w-full truncate text-sm font-medium text-ink">{file.name}</span>
          ) : (
            <span className="text-sm text-ink-500">
              <span className="font-semibold text-ink">Drop a video</span> or click to browse
            </span>
          )}
          <span className="text-xs text-ink-400">MP4, MOV, MKV, WEBM · up to 2 GB</span>
          <input ref={inputRef} type="file" accept="video/*,.mkv" className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-xl2 border border-line bg-cream-50 px-4 py-3.5 focus-within:border-clay-300">
          <LinkIcon width="18" height="18" className="shrink-0 text-ink-400" />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste a YouTube or video URL"
            className="w-full bg-transparent text-sm text-ink placeholder:text-ink-400 focus:outline-none"
          />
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
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Captions">
            <Chip active={captionStyle === "bold_center"} onClick={() => setCaptionStyle("bold_center")}>Bold center</Chip>
            <Chip active={captionStyle === "clean_lower"} onClick={() => setCaptionStyle("clean_lower")}>Clean lower</Chip>
          </Field>
          <Field label="Quality">
            <Chip active={model === "base"} onClick={() => setModel("base")}>Faster</Chip>
            <Chip active={model === "small"} onClick={() => setModel("small")}>Sharper</Chip>
          </Field>
        </div>
      </div>

      {error && (
        <p className="mt-5 rounded-xl border border-clay/30 bg-clay-100 px-4 py-3 text-sm text-clay-600">{error}</p>
      )}

      <button onClick={submit} disabled={!canSubmit} className="btn-primary mt-6 w-full text-[15px]">
        {submitting ? <><Spinner width="18" height="18" /> Starting…</> : <>Generate clips <ArrowRight width="18" height="18" /></>}
      </button>
      <p className="mt-3 text-center text-xs text-ink-400">No account needed · runs locally · your video stays private</p>
    </div>
  );
}
