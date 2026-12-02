import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.js";
import { navigate } from "../router.js";
import { timeAgo } from "../components/ProjectTile.jsx";
import {
  CheckIcon, ClockIcon, CpuIcon, DownloadIcon, LockIcon, Spinner, StopIcon, TrashIcon, InfoIcon, RefreshIcon, PlayIcon,
} from "../components/Icons.jsx";

const ASPECTS = [["9:16", "Vertical", "Shorts, Reels, TikTok"], ["16:9", "Wide", "YouTube"], ["1:1", "Square", "Feeds"]];
const STYLES = [["default", "Bold", "Dark, high energy"], ["paper", "Paper", "Warm, editorial"], ["blueprint", "Blueprint", "Technical lines"]];
const AUDIENCES = [["general", "Everyone", "Plain English"], ["eli5", "Beginners", "Like I'm 5"], ["technical", "Experts", "More depth"]];
const BUDGETS = [[2, "$2", "Simple topics"], [3, "$3", "Recommended"], [5, "$5", "Detailed topics"]];
const MAX = 12000;
const EXAMPLES = [
  "How do noise-cancelling headphones work?",
  "Why compound interest makes saving early so powerful",
  "What happens to your body when you drink coffee",
  "How a bill becomes law, in five steps",
];

// The run's stages, in order. The engine's progress labels map onto them.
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
  for (const text of [...(ex.steps || []), ex.message || ""]) {
    STAGES.forEach(([, re], i) => { if (re.test(text) && i > best) best = i; });
  }
  return best;
}
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

function Choice({ value, options, onChange, label }) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-1 rounded-2xl bg-cream-100 p-1">
        {options.map(([v, text, hint]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
            className={`rounded-xl px-2.5 py-2 text-left text-sm transition-colors ${value === v ? "bg-paper font-semibold text-ink shadow-sm" : "text-ink-500 hover:text-ink"}`}>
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
        <p className="text-sm font-semibold text-ink">{ex.message === "Stopping" ? "Stopping" : STAGES[stage][0]}</p>
        <p className="text-xs tabular-nums text-ink-400">{mmss(now - ex.createdAt)} elapsed</p>
      </div>
      <div className="mt-2 grid grid-cols-6 gap-1" aria-hidden="true">
        {STAGES.map(([name], i) => (
          <span key={name} className={`h-1.5 rounded-full ${i < stage ? "bg-clay" : i === stage ? "animate-pulse bg-clay/60" : "bg-cream-200"}`} />
        ))}
      </div>
      <ol className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        {STAGES.map(([name], i) => (
          <li key={name} className={`flex items-center gap-1.5 text-xs ${i <= stage ? "text-ink-600" : "text-ink-400/60"}`}>
            {i < stage ? <CheckIcon width="12" height="12" className="shrink-0 text-pine" /> : i === stage ? <Spinner width="11" height="11" className="shrink-0 text-clay" /> : <span className="h-3 w-3 shrink-0 rounded-full border border-current" />}
            {name}
          </li>
        ))}
      </ol>
      {ex.note && <p className="mt-3 line-clamp-2 rounded-xl bg-cream-50 px-3 py-2 text-xs italic text-ink-500">{ex.note}</p>}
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

function ExplainerCard({ ex, onChange, onRemove, onReuse, highlight }) {
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const [label, tone] = BADGE[ex.status] || BADGE.error;
  useEffect(() => { if (highlight) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [highlight]);
  const act = async (fn) => { setBusy(true); try { await fn(); } catch (e) { window.alert(e.message); } finally { setBusy(false); } };
  const shape = ex.options?.aspect === "9:16" ? "aspect-[9/16] max-h-[70vh]" : ex.options?.aspect === "1:1" ? "aspect-square" : "aspect-video";
  return (
    <li ref={ref} className={`card overflow-hidden transition-shadow ${highlight ? "ring-2 ring-clay/40" : ""}`}>
      {ex.hasVideo && (
        <div className="grid place-items-center bg-night">
          <video controls preload="metadata" playsInline src={`/api/explainers/${ex.id}/video`} className={`w-full ${shape} object-contain`} />
        </div>
      )}
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="line-clamp-2 font-display text-lg font-bold leading-snug">{ex.title}</p>
            <p className="mt-0.5 text-xs text-ink-400">{ex.options?.aspect} · {timeAgo(ex.createdAt)} · cap ${ex.options?.budget}</p>
          </div>
          <span className={`badge shrink-0 ${tone}`}>{label}</span>
        </div>

        {ex.status === "running" && <Progress ex={ex} />}
        {ex.status === "error" && <p className="mt-3 rounded-xl bg-magenta-100/60 px-3 py-2 text-sm text-magenta">{ex.error}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {ex.hasVideo && <a href={`/api/explainers/${ex.id}/video?download=1`} className="btn-primary px-4 py-2 text-sm"><DownloadIcon width="15" height="15" /> Download</a>}
          {ex.status === "running" ? (
            <button type="button" disabled={busy || ex.message === "Stopping"} onClick={() => window.confirm("Stop making this explainer? Spending stops too.") && act(async () => onChange((await api.cancelExplainer(ex.id)).explainer))}
              className="btn-ghost px-4 py-2 text-sm"><StopIcon width="14" height="14" /> {ex.message === "Stopping" ? "Stopping" : "Cancel"}</button>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => act(() => onReuse(ex))} className="btn-ghost px-4 py-2 text-sm">
                <RefreshIcon width="14" height="14" /> {ex.status === "done" ? "Make another like this" : "Try again"}
              </button>
              <button type="button" disabled={busy} onClick={() => window.confirm("Delete this explainer?") && act(async () => { await api.deleteExplainer(ex.id); onRemove(ex.id); })}
                className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-ink-400 hover:text-magenta"><TrashIcon width="13" height="13" />Delete</button>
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
  const [form, setForm] = useState({ topic: "", aspect: "9:16", style: "default", audience: "general", budget: 3 });
  const [showOptions, setShowOptions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(null);
  const timer = useRef(null);
  const topicRef = useRef(null);

  const staff = user?.role === "superadmin" || user?.role === "staff";
  const anth = workspace?.ai?.providers?.anthropic || {};
  const hasKey = anth.personal || (staff && anth.managed);

  const load = () => api.explainers().then((d) => { setList(d.explainers); return d.explainers; }).catch((e) => { setError(e.message); return null; });
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const items = await load();
      if (alive) timer.current = setTimeout(tick, items?.some((x) => x.status === "running") ? 5000 : 30000);
    };
    tick();
    return () => { alive = false; clearTimeout(timer.current); };
  }, []);

  if (workspace && !workspace.explainers) {
    return <div className="wrap py-24 text-center text-ink-500">Explainers aren't available on your account yet.</div>;
  }

  const running = list?.find((x) => x.status === "running");
  const tooShort = form.topic.trim().length < 10;
  const summary = `${ASPECTS.find((a) => a[0] === form.aspect)[1]} · ${STYLES.find((s) => s[0] === form.style)[1]} · ${AUDIENCES.find((a) => a[0] === form.audience)[1]} · up to $${form.budget}`;

  async function submit(e) {
    e.preventDefault();
    if (tooShort || running) return;
    setBusy(true);
    setError(null);
    try {
      const { explainer } = await api.createExplainer(form);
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
    const { aspect, style, audience, budget } = ex.options || {};
    setForm((f) => ({ ...f, topic, aspect: aspect || f.aspect, style: style || f.style, audience: audience || f.audience, budget: budget || f.budget }));
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => topicRef.current?.focus(), 400);
  }

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 max-w-2xl">
        <p className="kicker">Pilot</p>
        <h1 className="page-title mt-2">Explainers</h1>
        <p className="mt-2 text-ink-500">Turn a topic, notes or an article into a short animated explainer with motion graphics, music and sound, ready to post.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <form onSubmit={submit} className="card p-5 sm:p-7">
          <label className="label" htmlFor="ex-topic">What should it explain?</label>
          <textarea id="ex-topic" ref={topicRef} rows={6} maxLength={MAX} value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e); }}
            className="input resize-y py-3 leading-relaxed" placeholder="A question, a topic, or paste your notes, an article or a script. The first line becomes the title." />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {!form.topic && EXAMPLES.map((t) => (
                <button key={t} type="button" onClick={() => setForm({ ...form, topic: t })}
                  className="rounded-full border border-line bg-paper px-3 py-1 text-xs text-ink-600 transition-colors hover:border-clay/40 hover:text-ink">{t}</button>
              ))}
            </div>
            <span className={`text-xs tabular-nums ${form.topic.length > MAX * 0.9 ? "text-magenta" : "text-ink-400"}`}>{form.topic.length.toLocaleString()} / {MAX.toLocaleString()}</span>
          </div>

          <div className="mt-5 rounded-2xl border border-line">
            <button type="button" onClick={() => setShowOptions((v) => !v)} aria-expanded={showOptions}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
              <span className="min-w-0"><span className="block text-sm font-semibold text-ink">Options</span><span className="block truncate text-xs text-ink-400">{summary}</span></span>
              <span className="text-xs font-bold text-clay-600">{showOptions ? "Done" : "Change"}</span>
            </button>
            {showOptions && (
              <div className="grid gap-4 border-t border-line p-4">
                <Choice label="Format" value={form.aspect} options={ASPECTS} onChange={(aspect) => setForm({ ...form, aspect })} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Choice label="Look" value={form.style} options={STYLES} onChange={(style) => setForm({ ...form, style })} />
                  <Choice label="Audience" value={form.audience} options={AUDIENCES} onChange={(audience) => setForm({ ...form, audience })} />
                </div>
                <div>
                  <Choice label="Spending cap on your Anthropic account" value={form.budget} options={BUDGETS} onChange={(budget) => setForm({ ...form, budget })} />
                  <p className="mt-1.5 text-xs text-ink-400">A hard limit: work stops at this amount. Most explainers cost less.</p>
                </div>
              </div>
            )}
          </div>

          {error && <p role="alert" className="mt-4 rounded-xl bg-magenta-100/60 px-4 py-3 text-sm text-magenta">{error}</p>}
          {!hasKey ? (
            <div className="mt-5 rounded-2xl border border-honey/40 bg-honey/10 p-4 text-sm text-ink-600">
              <b className="text-ink">One step first: add your Anthropic API key.</b> Explainers run on Claude in your own Anthropic account, so usage is billed there.{" "}
              <button type="button" onClick={() => navigate("/settings")} className="font-bold text-clay-600 hover:underline">Open Account settings</button>
            </div>
          ) : (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button className="btn-primary px-6 py-3" disabled={busy || !!running || tooShort}>
                {busy ? <Spinner width="16" height="16" /> : <PlayIcon width="16" height="16" />}
                Make explainer
              </button>
              <span className="text-xs text-ink-400">{running ? "One explainer at a time. Wait for the current one to finish." : tooShort ? "Write at least a sentence." : "About 10 to 25 minutes."}</span>
            </div>
          )}
        </form>

        <aside className="grid content-start gap-3">
          <div className="card p-5">
            <p className="font-semibold">How it works</p>
            <ol className="mt-3 space-y-3 text-sm text-ink-500">
              {[["Describe it", "A question, a topic, or your notes."], ["Claude makes it", "Script, animated scenes, music and sound, then a quality check."], ["Download and post", "45 to 75 seconds, ready for Shorts, Reels and TikTok."]].map(([h, t], i) => (
                <li key={h} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-clay-100 text-xs font-bold text-clay-600">{i + 1}</span><span><b className="text-ink">{h}.</b> {t}</span></li>
              ))}
            </ol>
          </div>
          <div className="card p-5">
            <p className="flex items-center gap-2 font-semibold"><LockIcon width="15" height="15" className="text-clay" /> Private and contained</p>
            <ul className="mt-3 space-y-2 text-sm text-ink-500">
              <li>Runs in an isolated sandbox in your own Anthropic account.</li>
              <li>Your key never enters the sandbox, and it can't browse the web.</li>
              <li>Only the finished video comes back, checked by us.</li>
            </ul>
          </div>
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
        <div className="card mt-4 flex flex-col items-center px-6 py-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-clay-100 text-clay"><CpuIcon width="24" height="24" /></span>
          <p className="mt-4 font-semibold">No explainers yet</p>
          <p className="mt-1 max-w-sm text-sm text-ink-500">Pick an example above to see what it can do.</p>
        </div>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {list.map((ex) => (
            <ExplainerCard key={ex.id} ex={ex} highlight={fresh === ex.id} onReuse={reuse}
              onChange={(n) => setList((l) => l.map((x) => (x.id === n.id ? n : x)))}
              onRemove={(id) => setList((l) => l.filter((x) => x.id !== id))} />
          ))}
        </ul>
      )}
      <p className="mt-8 flex items-center gap-1.5 text-xs text-ink-400"><ClockIcon width="12" height="12" />Built on the open-source video-explainer skill (MIT licence).</p>
    </div>
  );
}
