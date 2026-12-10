import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { refreshAuth, useAuth } from "../auth.js";
import { navigate } from "../router.js";
import { timeAgo } from "../components/ProjectTile.jsx";
import { SpotlightArea, reducedMotion } from "../components/motion.jsx";
import ConfirmAction from "../components/ConfirmAction.jsx";
import {
  CheckIcon, CpuIcon, DownloadIcon, LockIcon, Spinner, StopIcon, TrashIcon, InfoIcon, RefreshIcon, PlayIcon, ArrowRight,
} from "../components/Icons.jsx";

const ASPECTS = [["9:16", "Vertical", "Shorts, Reels, TikTok"], ["16:9", "Wide", "YouTube"], ["1:1", "Square", "Feeds"]];
const STYLES = [["default", "Bold", "Dark, high energy"], ["paper", "Paper", "Warm, editorial"], ["blueprint", "Blueprint", "Technical lines"],
  ["objects", "Object story", "Hero objects with labels, like a museum or evidence file. Needs a Gemini key"]];
const AUDIENCES = [["general", "Everyone", "Plain English"], ["eli5", "Beginners", "Like I'm 5"], ["technical", "Experts", "More depth"]];
const BUDGETS = [[2, "$2", "Simple topics"], [3, "$3", "Recommended"], [5, "$5", "Detailed topics"]];
const MAX = 12000;
const EXAMPLES = [
  "How do noise-cancelling headphones work?",
  "Why compound interest makes saving early so powerful",
  "What happens to your body when you drink coffee",
  "How a bill becomes law, in five steps",
];

const STAGES = [
  ["Setting up", /setting up|starting|preparing/i],
  ["Writing the script", /writing the script|reviewing|timing/i],
  ["Building scenes", /scene|working|sound/i],
  ["Rendering", /render/i],
  ["Quality check", /quality/i],
  ["Finishing", /finishing/i],
];
function stageOf(ex) {
  let best = 0;
  for (const text of [...(ex.steps || []), ex.message || ""]) STAGES.forEach(([, re], i) => { if (re.test(text) && i > best) best = i; });
  return best;
}
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

// A looping mock of what comes out: three short animated scenes in a phone frame.
function LivePreview() {
  return (
    <div className="relative mx-auto w-[168px] shrink-0 select-none" aria-hidden="true">
      <div className="absolute -inset-6 -z-10 animate-glow rounded-full bg-clay/20 blur-2xl" />
      <div className="relative aspect-[9/16] overflow-hidden rounded-[1.6rem] border-[5px] border-ink bg-night shadow-lift">
        <div className="ex-scene grid content-center gap-3 p-4" style={{ animationDelay: "0s" }}>
          <p className="ex-rise text-[10px] font-bold uppercase tracking-[0.2em] text-honey">Save early</p>
          <p className="ex-rise font-display text-3xl font-extrabold leading-none text-white" style={{ animationDelay: "0.2s" }}>$1,000</p>
          <div className="mt-2 flex h-16 items-end gap-1.5">
            {[20, 32, 46, 64, 88, 100].map((h, i) => <span key={h} className="ex-bar flex-1 rounded-t bg-clay" style={{ height: `${h}%`, animationDelay: `${0.15 * i}s` }} />)}
          </div>
        </div>
        <div className="ex-scene grid content-center p-4" style={{ animationDelay: "3s" }}>
          <svg viewBox="0 0 120 90" className="w-full">
            <path d="M5 80 C 30 78, 45 70, 60 55 S 95 15, 115 8" fill="none" stroke="#FFA41B" strokeWidth="4" strokeLinecap="round" className="ex-draw" style={{ animationDelay: "3s" }} />
            <circle cx="115" cy="8" r="5" fill="#fff" className="ex-rise" style={{ animationDelay: "3.6s" }} />
          </svg>
          <p className="ex-rise mt-3 text-center text-sm font-bold text-white" style={{ animationDelay: "3.3s" }}>Growth compounds</p>
        </div>
        <div className="ex-scene grid content-end p-4 pb-8" style={{ animationDelay: "6s" }}>
          <p className="text-center font-display text-xl font-extrabold leading-tight text-white">
            {["Start", "small.", "Start", "now."].map((w, i) => <span key={i} className={`ex-word mr-1 ${i === 3 ? "text-honey" : ""}`} style={{ animationDelay: `${6 + 0.18 * i}s` }}>{w}</span>)}
          </p>
        </div>
        <span className="absolute left-2 top-2 rounded-md bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-white/80">0:48</span>
      </div>
    </div>
  );
}

// Placeholder that types example prompts while the box is empty.
function useTypingPlaceholder(active) {
  const [text, setText] = useState(EXAMPLES[0]);
  useEffect(() => {
    if (!active || reducedMotion()) return undefined;
    let i = 0, n = 0, dir = 1, wait = 0;
    const t = setInterval(() => {
      if (wait > 0) { wait -= 1; return; }
      const full = EXAMPLES[i];
      n += dir;
      setText(full.slice(0, n));
      if (n >= full.length) { dir = -1; wait = 40; }
      else if (n <= 0) { dir = 1; i = (i + 1) % EXAMPLES.length; wait = 6; }
    }, 45);
    return () => clearInterval(t);
  }, [active]);
  return text;
}

function Choice({ value, options, onChange, label }) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-1 rounded-2xl bg-cream-100 p-1">
        {options.map(([v, text, hint]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
            className={`cursor-pointer rounded-xl px-2.5 py-2 text-left text-sm transition-all duration-200 ${value === v ? "bg-paper font-semibold text-ink shadow-sm" : "text-ink-500 hover:bg-paper/50 hover:text-ink"}`}>
            {text}{hint && <span className="block truncate text-[11px] font-normal text-ink-400">{hint}</span>}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function Progress({ ex }) {
  const now = useNow(true);
  const stage = stageOf(ex);
  return (
    <div className="mt-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <span className="relative flex h-2.5 w-2.5"><span className="absolute inset-0 animate-ping-soft rounded-full bg-clay" /><span className="relative h-2.5 w-2.5 rounded-full bg-clay" /></span>
          {ex.message === "Stopping" ? "Stopping" : STAGES[stage][0]}
        </p>
        <p className="text-xs tabular-nums text-ink-400">{mmss(now - ex.createdAt)}</p>
      </div>
      <div className="mt-2.5 grid grid-cols-6 gap-1" aria-hidden="true">
        {STAGES.map(([name], i) => (
          <span key={name} className={`h-1.5 overflow-hidden rounded-full ${i < stage ? "bg-clay" : i === stage ? "animate-stripes bg-clay/50" : "bg-cream-200"}`}
            style={i === stage ? { backgroundImage: "linear-gradient(45deg, rgba(255,255,255,.35) 25%, transparent 25%, transparent 50%, rgba(255,255,255,.35) 50%, rgba(255,255,255,.35) 75%, transparent 75%)", backgroundSize: "14px 14px" } : undefined} />
        ))}
      </div>
      <ol className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        {STAGES.map(([name], i) => (
          <li key={name} className={`flex items-center gap-1.5 text-xs transition-colors ${i <= stage ? "text-ink-600" : "text-ink-400/60"}`}>
            {i < stage ? <CheckIcon width="12" height="12" className="shrink-0 animate-pop-in text-pine" /> : i === stage ? <Spinner width="11" height="11" className="shrink-0 text-clay" /> : <span className="h-3 w-3 shrink-0 rounded-full border border-current" />}
            {name}
          </li>
        ))}
      </ol>
      {ex.note && <p key={ex.note} className="mt-3 line-clamp-2 animate-slide-in rounded-xl bg-cream-50 px-3 py-2 text-xs italic text-ink-500">{ex.note}</p>}
      <p className="mt-2 text-xs text-ink-400">Usually 10 to 25 minutes. You can leave this page; it keeps going.</p>
    </div>
  );
}

const BADGE = {
  running: ["Making", "border-clay/25 bg-clay-100 text-clay-600"],
  done: ["Ready", "border-pine/25 bg-pine-100 text-pine"],
  error: ["Failed", "border-magenta/25 bg-magenta-100 text-magenta"],
  canceled: ["Canceled", "border-line bg-cream-100 text-ink-500"],
};

function ExplainerCard({ ex, index, onChange, onRemove, onReuse, highlight }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const ref = useRef(null);
  const [label, tone] = BADGE[ex.status] || BADGE.error;
  useEffect(() => { if (highlight) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [highlight]);
  const act = async (fn) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const shape = ex.options?.aspect === "9:16" ? "aspect-[9/16] max-h-[70vh]" : ex.options?.aspect === "1:1" ? "aspect-square" : "aspect-video";
  return (
    <li ref={ref} style={{ animationDelay: `${Math.min(index, 6) * 60}ms` }}
      className={`spotlight card animate-rise transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lift ${highlight ? "ring-2 ring-clay/40" : ""}`}>
      {ex.hasVideo && (
        <div className="grid place-items-center overflow-hidden rounded-t-[inherit] bg-night">
          <video controls preload="metadata" playsInline src={`/api/explainers/${ex.id}/video`} className={`w-full cursor-pointer ${shape} object-contain`} />
        </div>
      )}
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="line-clamp-2 font-display text-lg font-bold leading-snug">{ex.title}</p>
            <p className="mt-0.5 text-xs text-ink-400">{ex.options?.aspect} · {timeAgo(ex.createdAt)} · {ex.options?.payWith === "credits" ? `${(ex.charged || 0).toLocaleString()} credits${ex.refunded ? " (refunded)" : ""}` : `limit $${ex.options?.budget}`}</p>
          </div>
          <span className={`badge shrink-0 ${tone}`}>{label}</span>
        </div>

        {ex.status === "running" && <Progress ex={ex} />}
        {ex.status === "error" && <p className="mt-3 rounded-xl bg-magenta-100/60 px-3 py-2 text-sm text-magenta">{ex.error}</p>}
        {err && <p role="alert" className="mt-3 animate-slide-in rounded-xl bg-magenta-100/60 px-3 py-2 text-sm text-magenta">{err}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {ex.hasVideo && <a href={`/api/explainers/${ex.id}/video?download=1`} className="btn-primary cursor-pointer px-4 py-2 text-sm"><DownloadIcon width="15" height="15" /> Download</a>}
          {ex.status === "running" ? (
            <ConfirmAction align="left" title="Stop this explainer?" body="Work stops right away and nothing more is spent on your AI account."
              confirmLabel="Stop it" cancelLabel="Keep going" busy={busy} disabled={ex.message === "Stopping"}
              onConfirm={() => act(async () => onChange((await api.cancelExplainer(ex.id)).explainer))}
              buttonClass="btn-ghost cursor-pointer px-4 py-2 text-sm disabled:cursor-not-allowed">
              {!busy && <StopIcon width="14" height="14" />} {ex.message === "Stopping" ? "Stopping" : "Cancel"}
            </ConfirmAction>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => act(() => onReuse(ex))} className="btn-ghost cursor-pointer px-4 py-2 text-sm">
                <RefreshIcon width="14" height="14" /> {ex.status === "done" ? "Make another like this" : "Try again"}
              </button>
              <span className="ml-auto">
                <ConfirmAction title="Delete this explainer?" body="The video is removed for good." confirmLabel="Delete" busy={busy}
                  onConfirm={() => act(async () => { await api.deleteExplainer(ex.id); onRemove(ex.id); })}
                  buttonClass="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-ink-400 transition-colors hover:text-magenta">
                  {!busy && <TrashIcon width="13" height="13" />}Delete
                </ConfirmAction>
              </span>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

export default function ExplainersView() {
  const { user, workspace } = useAuth();
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ topic: "", aspect: "9:16", style: "default", audience: "general", budget: 3, payWith: "credits" });
  const [showOptions, setShowOptions] = useState(false);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(null);
  const timer = useRef(null);
  const typing = useRef(null);
  const topicRef = useRef(null);
  const placeholder = useTypingPlaceholder(!form.topic && !focused);

  // How this account can pay (admin switches): RinDrow credits, its own AI key, or both.
  const pay = workspace?.explainers || {};
  const both = pay.credits && pay.hasOwnKey;
  const payWith = both ? form.payWith : pay.hasOwnKey ? "own" : pay.credits ? "credits" : null;
  const connected = !!payWith;
  const credits = user?.credits ?? 0;
  const short = payWith === "credits" && credits < (pay.cost || 0);

  const load = () => api.explainers().then((d) => { setList(d.explainers); return d.explainers; }).catch((e) => { setError(e.message); return null; });
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const items = await load();
      if (alive) timer.current = setTimeout(tick, items?.some((x) => x.status === "running") ? 5000 : 30000);
    };
    tick();
    return () => { alive = false; clearTimeout(timer.current); clearInterval(typing.current); };
  }, []);

  if (workspace && !workspace.explainers) {
    return <div className="wrap py-24 text-center text-ink-500">Explainers aren't available on your account yet.</div>;
  }

  const running = list?.find((x) => x.status === "running");
  const tooShort = form.topic.trim().length < 10;
  const summary = `${ASPECTS.find((a) => a[0] === form.aspect)[1]} · ${STYLES.find((s) => s[0] === form.style)[1]} · ${AUDIENCES.find((a) => a[0] === form.audience)[1]}${payWith === "own" ? ` · up to $${form.budget}` : ""}`;

  // Clicking an example types it in, so the box feels alive.
  function typeIn(text) {
    clearInterval(typing.current);
    if (reducedMotion()) { setForm((f) => ({ ...f, topic: text })); return; }
    let n = 0;
    typing.current = setInterval(() => {
      n += 2;
      setForm((f) => ({ ...f, topic: text.slice(0, n) }));
      if (n >= text.length) { clearInterval(typing.current); topicRef.current?.focus(); }
    }, 14);
  }

  async function submit(e) {
    e.preventDefault();
    if (tooShort || running) return;
    setBusy(true);
    setError(null);
    try {
      const { explainer } = await api.createExplainer({ ...form, payWith });
      if (payWith === "credits") refreshAuth();
      setList((l) => [explainer, ...(l || [])]);
      setFresh(explainer.id);
      setForm((f) => ({ ...f, topic: "" }));
      clearTimeout(timer.current);
      timer.current = setTimeout(load, 4000);
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  }

  async function reuse(ex) {
    const { topic } = await api.explainerTopic(ex.id);
    const { aspect, style, audience, budget, payWith: pw } = ex.options || {};
    setForm((f) => ({ ...f, topic, aspect: aspect || f.aspect, style: style || f.style, audience: audience || f.audience,
      budget: BUDGETS.some(([b]) => b === budget) ? budget : f.budget, payWith: pw || f.payWith }));
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => topicRef.current?.focus(), 400);
  }

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-8 flex flex-col items-start gap-8 md:flex-row md:items-center md:justify-between">
        <div className="max-w-2xl animate-fade-up">
          <p className="kicker">New · Pilot</p>
          <h1 className="page-title mt-2">Explainers</h1>
          <p className="mt-3 text-lg leading-relaxed text-ink-500">Turn a topic, notes or an article into a short animated explainer with motion graphics, music and sound, ready to post.</p>
          <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-ink-600">
            {["45 to 75 seconds", "Vertical, wide or square", "Music and sound effects", "Quality-checked"].map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1"><CheckIcon width="12" height="12" className="text-pine" />{t}</span>
            ))}
          </div>
        </div>
        <div className="hidden animate-pop-in md:block md:pr-6"><LivePreview /></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <form onSubmit={submit} className="card animate-fade-up p-5 sm:p-7" style={{ animationDelay: "80ms" }}>
          <label className="label" htmlFor="ex-topic">What should it explain?</label>
          <div className={`rounded-2xl transition-shadow duration-300 ${focused ? "shadow-[0_0_0_4px_rgba(108,71,255,0.12)]" : ""}`}>
            <textarea id="ex-topic" ref={topicRef} rows={6} maxLength={MAX} value={form.topic}
              onChange={(e) => { clearInterval(typing.current); setForm({ ...form, topic: e.target.value }); }}
              onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e); }}
              className="input cursor-text resize-y py-3 leading-relaxed" placeholder={focused ? "A question, a topic, or paste notes, an article or a script. The first line becomes the title." : `${placeholder}▏`} />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {!form.topic && <span className="mr-1 text-xs font-semibold text-ink-400">Try</span>}
              {!form.topic && EXAMPLES.map((t, i) => (
                <button key={t} type="button" onClick={() => typeIn(t)} style={{ animationDelay: `${120 + i * 60}ms` }}
                  className="animate-rise cursor-pointer rounded-full border border-line bg-paper px-3 py-1 text-xs text-ink-600 transition-all duration-200 hover:-translate-y-0.5 hover:border-clay/40 hover:text-ink hover:shadow-sm active:translate-y-0">{t}</button>
              ))}
            </div>
            <span className={`text-xs tabular-nums transition-colors ${form.topic.length > MAX * 0.9 ? "text-magenta" : "text-ink-400"}`}>{form.topic.length.toLocaleString()} / {MAX.toLocaleString()}</span>
          </div>

          <div className="mt-5 overflow-hidden rounded-2xl border border-line transition-colors hover:border-clay/30">
            <button type="button" onClick={() => setShowOptions((v) => !v)} aria-expanded={showOptions}
              className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left">
              <span className="min-w-0"><span className="block text-sm font-semibold text-ink">Options</span><span className="block truncate text-xs text-ink-400">{summary}</span></span>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-clay-600">{showOptions ? "Done" : "Change"}
                <ArrowRight width="13" height="13" className={`transition-transform duration-300 ${showOptions ? "-rotate-90" : "rotate-90"}`} /></span>
            </button>
            <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${showOptions ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
              <div className="overflow-hidden">
                <div className="grid gap-4 border-t border-line p-4">
                  <Choice label="Format" value={form.aspect} options={ASPECTS} onChange={(aspect) => setForm({ ...form, aspect })} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Choice label="Look" value={form.style} options={STYLES} onChange={(style) => setForm({ ...form, style })} />
                    <Choice label="Audience" value={form.audience} options={AUDIENCES} onChange={(audience) => setForm({ ...form, audience })} />
                  </div>
                  {payWith === "own" && (
                    <div>
                      <Choice label="Spending limit per video" value={form.budget} options={BUDGETS} onChange={(budget) => setForm({ ...form, budget })} />
                      <p className="mt-1.5 text-xs text-ink-400">A hard limit on your connected AI account: work stops at this amount. Most explainers cost less.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {both && (
            <fieldset className="mt-5">
              <legend className="label">Pay with</legend>
              <div role="radiogroup" aria-label="Pay with" className="grid gap-2 sm:grid-cols-2">
                {[["credits", "RinDrow credits", `${(pay.cost || 0).toLocaleString()} credits per video, refunded if it fails`], ["own", "My AI account", "Billed to your connected account, with a spending limit"]].map(([v, t, h]) => (
                  <button key={v} type="button" role="radio" aria-checked={form.payWith === v} onClick={() => setForm({ ...form, payWith: v })}
                    className={`cursor-pointer rounded-2xl border p-3.5 text-left transition-all duration-200 ${form.payWith === v ? "border-clay bg-clay-100/40 ring-1 ring-clay" : "border-line bg-paper hover:border-clay/40"}`}>
                    <span className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">{t}
                      <span className={`grid h-4 w-4 place-items-center rounded-full border-2 ${form.payWith === v ? "border-clay bg-clay" : "border-line"}`}>{form.payWith === v && <span className="h-1.5 w-1.5 rounded-full bg-white" />}</span></span>
                    <span className="mt-0.5 block text-xs text-ink-400">{h}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {error && <p role="alert" className="mt-4 animate-slide-in rounded-xl bg-magenta-100/60 px-4 py-3 text-sm text-magenta">{error}</p>}
          {!connected ? (
            <div className="mt-5 flex flex-col gap-4 rounded-2xl border border-clay/20 bg-clay-100/40 p-4 sm:flex-row sm:items-center">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-clay text-white"><CpuIcon width="20" height="20" /></span>
              <div className="min-w-0 flex-1 text-sm text-ink-600">
                <p className="font-semibold text-ink">Connect your AI account to start</p>
                <p className="mt-0.5">The explainer studio runs on your connected AI account, so generation is billed there at cost. Add your AI key under AI providers; it takes a minute.</p>
              </div>
              <button type="button" onClick={() => navigate("/settings")} className="btn-primary shrink-0 cursor-pointer px-5 py-2.5 text-sm">Connect <ArrowRight width="15" height="15" /></button>
            </div>
          ) : (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button className="btn-primary group relative cursor-pointer overflow-hidden px-6 py-3 disabled:cursor-not-allowed" disabled={busy || !!running || tooShort || short}>
                {!busy && !running && !tooShort && !short && <span aria-hidden="true" className="ex-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-white/25" />}
                {busy ? <Spinner width="16" height="16" /> : <PlayIcon width="16" height="16" className="transition-transform group-hover:scale-110" />}
                Make explainer{payWith === "credits" && <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold tabular-nums">{(pay.cost || 0).toLocaleString()} credits</span>}
              </button>
              <span className="text-xs text-ink-400">{running ? "One explainer at a time. Wait for the current one to finish."
                : short ? <>You have {credits.toLocaleString()} credits. <button type="button" onClick={() => navigate("/billing")} className="font-bold text-clay-600 hover:underline">Get more</button></>
                  : tooShort ? "Write at least a sentence." : "About 10 to 25 minutes. Ctrl + Enter also works."}</span>
            </div>
          )}
        </form>

        <aside className="grid content-start gap-3">
          <SpotlightArea className="grid gap-3">
            <div className="spotlight card animate-fade-up p-5" style={{ animationDelay: "140ms" }}>
              <p className="font-semibold">How it works</p>
              <ol className="mt-3 space-y-3 text-sm text-ink-500">
                {[["Describe it", "A question, a topic, or your notes."], ["We make it", "Script, animated scenes, music and sound, then a quality check."], ["Download and post", "Ready for Shorts, Reels and TikTok."]].map(([h, t], i) => (
                  <li key={h} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-clay-100 text-xs font-bold text-clay-600">{i + 1}</span><span><b className="text-ink">{h}.</b> {t}</span></li>
                ))}
              </ol>
            </div>
            <div className="spotlight card animate-fade-up p-5" style={{ animationDelay: "200ms" }}>
              <p className="flex items-center gap-2 font-semibold"><LockIcon width="15" height="15" className="text-clay" /> Private and contained</p>
              <ul className="mt-3 space-y-2 text-sm text-ink-500">
                <li>Each video is made in an isolated, private workspace.</li>
                <li>No keys ever enter it, and it can't browse the web.</li>
                <li>Only the finished video comes back, checked by us.</li>
              </ul>
            </div>
          </SpotlightArea>
          <p className="flex items-start gap-2 px-1 text-xs text-ink-400"><InfoIcon width="13" height="13" className="mt-0.5 shrink-0" />No voiceover yet. Facts come from what you give it, so paste the key points for best results.</p>
        </aside>
      </div>

      <div className="mt-12 flex items-end justify-between gap-3">
        <h2 className="font-display text-xl font-bold">Your explainers</h2>
        {list?.length > 0 && <span className="text-sm text-ink-400">{list.length}</span>}
      </div>
      {!list ? (
        <div className="grid place-items-center py-16 text-clay"><Spinner width="26" height="26" /></div>
      ) : !list.length ? (
        <div className="card mt-4 flex animate-fade-up flex-col items-center px-6 py-10 text-center">
          <span className="relative grid h-14 w-14 place-items-center">
            <span className="absolute inset-0 animate-ping-soft rounded-full bg-clay/30" />
            <span className="relative grid h-14 w-14 place-items-center rounded-full bg-clay-100 text-clay"><PlayIcon width="22" height="22" /></span>
          </span>
          <p className="mt-4 font-semibold">Your first explainer will appear here</p>
          <p className="mt-1 max-w-sm text-sm text-ink-500">Pick one of the examples above to see what it can do.</p>
        </div>
      ) : (
        <SpotlightArea>
          <ul className="mt-4 grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {list.map((ex, i) => (
              <ExplainerCard key={ex.id} ex={ex} index={i} highlight={fresh === ex.id} onReuse={reuse}
                onChange={(n) => setList((l) => l.map((x) => (x.id === n.id ? n : x)))}
                onRemove={(id) => setList((l) => l.filter((x) => x.id !== id))} />
            ))}
          </ul>
        </SpotlightArea>
      )}
    </div>
  );
}
