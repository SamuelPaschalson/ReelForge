import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.js";
import { navigate } from "../router.js";
import { timeAgo } from "../components/ProjectTile.jsx";
import { CheckIcon, ClockIcon, CpuIcon, DownloadIcon, LockIcon, Spinner, StopIcon, TrashIcon, InfoIcon } from "../components/Icons.jsx";

const ASPECTS = [["9:16", "Vertical", "Shorts, Reels, TikTok"], ["16:9", "Wide", "YouTube"], ["1:1", "Square", "Feeds"]];
const STYLES = [["default", "Bold"], ["paper", "Paper"], ["blueprint", "Blueprint"]];
const AUDIENCES = [["general", "Everyone"], ["eli5", "Explain like I'm 5"], ["technical", "Technical"]];
const BUDGETS = [2, 3, 5];
const MAX = 12000;

function Segmented({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-2xl bg-cream-100 p-1">
      {options.map(([v, text, hint]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`flex-1 rounded-xl px-3 py-2 text-left text-sm transition-colors ${value === v ? "bg-paper font-semibold text-ink shadow-sm" : "text-ink-500 hover:text-ink"}`}>
          {text}{hint && <span className="block text-[11px] font-normal text-ink-400">{hint}</span>}
        </button>
      ))}
    </div>
  );
}

const STATUS = {
  running: ["Making", "border-clay/25 bg-clay-100 text-clay-600"],
  done: ["Ready", "border-pine/25 bg-pine-100 text-pine"],
  error: ["Failed", "border-magenta/25 bg-magenta-100 text-magenta"],
  canceled: ["Canceled", "border-line bg-cream-100 text-ink-500"],
};

function ExplainerCard({ ex, onChange, onRemove }) {
  const [busy, setBusy] = useState(false);
  const [label, tone] = STATUS[ex.status] || STATUS.error;
  const act = async (fn) => { setBusy(true); try { await fn(); } catch (e) { window.alert(e.message); } finally { setBusy(false); } };
  const vertical = ex.options?.aspect === "9:16";
  return (
    <li className="card overflow-hidden">
      <div className={`grid gap-0 ${ex.hasVideo ? (vertical ? "sm:grid-cols-[220px_1fr]" : "") : ""}`}>
        {ex.hasVideo && (
          <video controls preload="metadata" playsInline src={`/api/explainers/${ex.id}/video`}
            className={`w-full bg-night ${vertical ? "aspect-[9/16] sm:h-full" : ex.options?.aspect === "1:1" ? "aspect-square" : "aspect-video"} object-contain`} />
        )}
        <div className="flex min-w-0 flex-col p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-bold">{ex.title}</p>
              <p className="text-xs text-ink-400">{ex.options?.aspect} · {timeAgo(ex.createdAt)} · cap ${ex.options?.budget}</p>
            </div>
            <span className={`badge shrink-0 ${tone}`}>{ex.status === "running" && <Spinner width="11" height="11" />}{label}</span>
          </div>

          {ex.status === "running" && (
            <div className="mt-4">
              <p className="text-sm font-semibold text-ink">{ex.message || "Working"}</p>
              <p className="mt-0.5 text-xs text-ink-400">Usually 10 to 25 minutes. You can leave this page; it keeps going.</p>
              <ol className="mt-3 space-y-1.5">
                {(ex.steps || []).slice(-5).map((s) => (
                  <li key={s.t} className="flex items-center gap-2 text-xs text-ink-500"><CheckIcon width="12" height="12" className="shrink-0 text-pine" /><span className="truncate">{s.text}</span></li>
                ))}
              </ol>
            </div>
          )}
          {ex.status === "error" && <p className="mt-3 rounded-xl bg-magenta-100/60 px-3 py-2 text-sm text-magenta">{ex.error}</p>}

          <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
            {ex.hasVideo && <a href={`/api/explainers/${ex.id}/video?download=1`} className="btn-primary px-4 py-2 text-sm"><DownloadIcon width="15" height="15" /> Download</a>}
            {ex.status === "running" ? (
              <button type="button" disabled={busy || ex.message === "Stopping"} onClick={() => act(async () => onChange((await api.cancelExplainer(ex.id)).explainer))}
                className="btn-ghost px-4 py-2 text-sm"><StopIcon width="14" height="14" /> {ex.message === "Stopping" ? "Stopping" : "Cancel"}</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => window.confirm("Delete this explainer?") && act(async () => { await api.deleteExplainer(ex.id); onRemove(ex.id); })}
                className="ml-auto text-xs font-semibold text-ink-400 hover:text-magenta"><TrashIcon width="13" height="13" className="mr-1 inline" />Delete</button>
            )}
          </div>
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
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);

  const staff = user?.role === "superadmin" || user?.role === "staff";
  const anth = workspace?.ai?.providers?.anthropic || {};
  const hasKey = anth.personal || (staff && anth.managed);

  const load = () => api.explainers().then((d) => { setList(d.explainers); return d.explainers; }).catch((e) => setError(e.message));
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

  const running = list?.some((x) => x.status === "running");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { explainer } = await api.createExplainer(form);
      setList((l) => [explainer, ...(l || [])]);
      setForm((f) => ({ ...f, topic: "" }));
      clearTimeout(timer.current);
      timer.current = setTimeout(load, 4000);
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-8 max-w-2xl">
        <p className="kicker">Pilot</p>
        <h1 className="page-title mt-2">Explainers</h1>
        <p className="mt-2 text-ink-500">Turn a topic, notes or an article into a short animated explainer with motion graphics, music and sound. Made by Claude in your own Anthropic account.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <form onSubmit={submit} className="card grid gap-5 p-6 sm:p-7">
          <div>
            <label className="label" htmlFor="ex-topic">What should it explain?</label>
            <textarea id="ex-topic" rows={7} maxLength={MAX} value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })}
              className="input resize-y py-3 leading-relaxed" placeholder={"How do noise-cancelling headphones work?\n\nOr paste notes, an article or a script. The first line becomes the title."} />
            <p className="mt-1 text-right text-xs text-ink-400">{form.topic.length.toLocaleString()} / {MAX.toLocaleString()}</p>
          </div>
          <div><p className="label">Format</p><Segmented label="Format" value={form.aspect} options={ASPECTS} onChange={(aspect) => setForm({ ...form, aspect })} /></div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div><p className="label">Look</p><Segmented label="Look" value={form.style} options={STYLES} onChange={(style) => setForm({ ...form, style })} /></div>
            <div><p className="label">Audience</p><Segmented label="Audience" value={form.audience} options={AUDIENCES} onChange={(audience) => setForm({ ...form, audience })} /></div>
          </div>
          <div>
            <p className="label">Spending cap on your Anthropic account</p>
            <Segmented label="Spending cap" value={form.budget} options={BUDGETS.map((b) => [b, `$${b}`, b === 3 ? "Recommended" : b === 2 ? "Simple topics" : "Detailed topics"])} onChange={(budget) => setForm({ ...form, budget })} />
            <p className="mt-1.5 text-xs text-ink-400">A hard limit: work stops at this amount. Most explainers cost less.</p>
          </div>
          {error && <p role="alert" className="rounded-xl bg-magenta-100/60 px-4 py-3 text-sm text-magenta">{error}</p>}
          {!hasKey ? (
            <div className="rounded-2xl border border-honey/40 bg-honey/10 p-4 text-sm text-ink-600">
              <b className="text-ink">Add your Anthropic API key first.</b> Explainers run on Claude in your own Anthropic account, so usage is billed there.
              <button type="button" onClick={() => navigate("/settings")} className="ml-1 font-bold text-clay-600 hover:underline">Open Account settings</button>
            </div>
          ) : (
            <button className="btn-primary justify-center py-3" disabled={busy || running || form.topic.trim().length < 10}>
              {busy ? <Spinner width="16" height="16" /> : <CpuIcon width="17" height="17" />}
              {running ? "One explainer at a time" : "Make explainer"}
            </button>
          )}
        </form>

        <aside className="grid content-start gap-3">
          <div className="card p-5">
            <p className="flex items-center gap-2 font-semibold"><LockIcon width="15" height="15" className="text-clay" /> Private and contained</p>
            <ul className="mt-3 space-y-2 text-sm text-ink-500">
              <li>Runs in an isolated cloud sandbox in your own Anthropic account.</li>
              <li>Your API key never enters the sandbox, and the sandbox can't browse the web.</li>
              <li>Only the finished video comes back, re-encoded and checked by us.</li>
            </ul>
          </div>
          <div className="card p-5">
            <p className="flex items-center gap-2 font-semibold"><ClockIcon width="15" height="15" className="text-clay" /> What to expect</p>
            <ul className="mt-3 space-y-2 text-sm text-ink-500">
              <li>45 to 75 seconds, with motion graphics, music and sound effects.</li>
              <li>Takes about 10 to 25 minutes. No voiceover yet.</li>
              <li>Facts come from what you give it, so paste the key points for best results.</li>
            </ul>
          </div>
          <p className="flex items-start gap-2 px-1 text-xs text-ink-400"><InfoIcon width="13" height="13" className="mt-0.5 shrink-0" />Built on the open-source video-explainer skill (MIT licence).</p>
        </aside>
      </div>

      <h2 className="mt-12 font-display text-xl font-bold">Your explainers</h2>
      {!list ? (
        <div className="grid place-items-center py-16 text-clay"><Spinner width="26" height="26" /></div>
      ) : !list.length ? (
        <p className="card mt-4 p-8 text-center text-sm text-ink-500">Nothing yet. Your first explainer will appear here.</p>
      ) : (
        <ul className="mt-4 grid gap-4 xl:grid-cols-2">
          {list.map((ex) => (
            <ExplainerCard key={ex.id} ex={ex}
              onChange={(n) => setList((l) => l.map((x) => (x.id === n.id ? n : x)))}
              onRemove={(id) => setList((l) => l.filter((x) => x.id !== id))} />
          ))}
        </ul>
      )}
    </div>
  );
}
