import { useEffect, useState } from "react";
import { api } from "../api.js";
import PlatformIcon from "../components/PlatformIcon.jsx";
import ConfirmAction from "../components/ConfirmAction.jsx";
import { CheckIcon, FilmIcon, InfoIcon, PlusIcon, Spinner } from "../components/Icons.jsx";

const CADENCE = [[12, "Twice a day"], [24, "Every day"], [48, "Every 2 days"], [168, "Every week"]];
const STORY_STYLES = [
  ["explainer", "Explainer", "Explains the topic step by step with concrete examples."],
  ["story", "Story", "Told as a story: a hook, rising tension and a satisfying ending."],
  ["facts", "Fast facts", "Surprising facts one after another, each a mini reveal."],
  ["motivation", "Motivation", "Direct, punchy lines to the viewer, building to a strong close."],
];
const LENGTHS = [[0.5, "30 s"], [1, "1 min"], [1.5, "90 s"], [3, "3 min"], [5, "5 min"]];
const CAPTIONS = [["bold_center", "Bold pop"], ["karaoke", "Karaoke"], ["clean_lower", "Clean lower"], ["boxed", "Boxed"], ["bold_yellow", "Bold yellow"], ["neon", "Neon"], ["minimal", "Minimal"], ["impact", "Impact"]];
const RECAP_VOICES = [
  ["am_michael", "Michael: calm, US male"], ["am_fenrir", "Fenrir: deep, US male"], ["am_puck", "Puck: lively, US male"],
  ["bm_george", "George: storyteller, UK male"], ["bm_fable", "Fable: UK male"], ["af_heart", "Heart: warm, US female"],
  ["af_bella", "Bella: bright, US female"], ["af_nicole", "Nicole: soft, US female"], ["bf_emma", "Emma: UK female"],
];
const LANG_VOICES = {
  English: RECAP_VOICES,
  Spanish: [["em_alex", "Alex: male"], ["ef_dora", "Dora: female"]],
  French: [["ff_siwis", "Siwis: female"]],
  Portuguese: [["pm_alex", "Alex: Brazilian male"], ["pf_dora", "Dora: Brazilian female"]],
  Hindi: [["hm_omega", "Omega: male"], ["hf_alpha", "Alpha: female"]],
  Italian: [["im_nicola", "Nicola: male"], ["if_sara", "Sara: female"]],
  Chinese: [["zm_yunxi", "Yunxi: Mandarin male"], ["zf_xiaoxiao", "Xiaoxiao: Mandarin female"]],
};
const RUN = {
  waiting: ["Waiting", "bg-cream-100 text-ink-600"],
  making: ["Making", "bg-clay-100 text-clay-600"],
  review: ["Ready to review", "bg-honey/30 text-ink-700"],
  scheduled: ["Scheduled", "bg-pine-100 text-pine"],
  failed: ["Failed", "bg-magenta-100 text-magenta"],
  skipped: ["Skipped", "bg-cream-100 text-ink-500"],
};
const when = (t) => new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const countTopics = (raw) => new Set(raw.split(/\r?\n/).map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 3)).size;

function Chip({ on, onClick, children, title }) {
  return <button type="button" title={title} onClick={onClick} className={`chip ${on ? "chip-on" : "chip-off"}`}>{children}</button>;
}

function NewSeries({ accounts, kits, onMade, onCancel }) {
  const [name, setName] = useState("");
  const [topics, setTopics] = useState("");
  const [style, setStyle] = useState("explainer");
  const [minutes, setMinutes] = useState(1);
  const [language, setLanguage] = useState("English");
  const [voice, setVoice] = useState("am_michael");
  const [captionStyle, setCaptionStyle] = useState("bold_center");
  const [kit, setKit] = useState("none");
  const [picked, setPicked] = useState(() => (accounts.length === 1 ? { [accounts[0].id]: true } : {}));
  const [time, setTime] = useState("18:00");
  const [every, setEvery] = useState(24);
  const [maxPerDay, setMaxPerDay] = useState(1);
  const [privacy, setPrivacy] = useState("public");
  const [approval, setApproval] = useState("auto");
  const [state, setState] = useState({ busy: false, error: null });
  const chosen = accounts.filter((a) => picked[a.id]);
  const voices = LANG_VOICES[language] || RECAP_VOICES;
  const nTopics = countTopics(topics);

  const pickLanguage = (lang) => {
    setLanguage(lang);
    const list = LANG_VOICES[lang] || RECAP_VOICES;
    if (!list.some(([v]) => v === voice)) setVoice(list[0][0]);
  };

  const make = async () => {
    setState({ busy: true, error: null });
    const [h, m] = time.split(":").map(Number);
    const anchor = new Date(); anchor.setHours(h || 0, m || 0, 0, 0);
    try {
      const s = await api.createGenSeries({
        name: name.trim() || undefined, topics, style, minutes, language, voice,
        aspect: "9:16", captionStyle, brandKitId: kit, music: "auto",
        everyHours: every, anchor: anchor.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        accountIds: chosen.map((a) => a.id), privacy, approval, maxPerDay,
      });
      onMade(s);
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };

  return (
    <div className="card mb-6 animate-fade-up p-5 sm:p-6">
      <h2 className="font-display text-lg font-bold">New series</h2>
      <p className="mt-1 text-sm text-ink-500">Give RinDrow a list of topics. On your schedule it turns the next one into a narrated Story video and posts it. One line per topic.</p>
      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <div>
            <label className="label" htmlFor="gs-name">Series name</label>
            <input id="gs-name" className="input w-full" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Space facts" />
            <p className="mt-1 text-xs text-ink-400">Optional. We use your first topic if you leave it blank.</p>
          </div>
          <div>
            <label className="label" htmlFor="gs-topics">Topics, one per line</label>
            <textarea id="gs-topics" className="input min-h-[140px] w-full resize-y" value={topics} onChange={(e) => setTopics(e.target.value)}
              placeholder={"Why the sky is blue\nHow black holes bend time\nThe story of the first computer"} />
            <p className="mt-1 text-xs text-ink-400">{nTopics ? `${nTopics} topic${nTopics === 1 ? "" : "s"} ready` : "Up to 60 topics."}</p>
          </div>
          <div>
            <p className="label">Style</p>
            <div className="flex flex-wrap gap-2">
              {STORY_STYLES.map(([k, l, hint]) => <Chip key={k} on={style === k} onClick={() => setStyle(k)} title={hint}>{l}</Chip>)}
            </div>
            <p className="mt-1 text-xs text-ink-400">{STORY_STYLES.find(([k]) => k === style)?.[2]}</p>
          </div>
          <div>
            <p className="label">Length</p>
            <div className="flex flex-wrap gap-2">{LENGTHS.map(([mm, l]) => <Chip key={mm} on={minutes === mm} onClick={() => setMinutes(mm)}>{l}</Chip>)}</div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="label">Language</p>
              <select className="input w-full" value={language} onChange={(e) => pickLanguage(e.target.value)}>
                {Object.keys(LANG_VOICES).map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <div>
              <p className="label">Narrator</p>
              <select className="input w-full" value={voice} onChange={(e) => setVoice(e.target.value)}>
                {voices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="label">Captions</p>
              <select className="input w-full" value={captionStyle} onChange={(e) => setCaptionStyle(e.target.value)}>
                {CAPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
            <div>
              <p className="label">Brand kit</p>
              <select className="input w-full" value={kit} onChange={(e) => setKit(e.target.value)}>
                <option value="none">None</option>
                {kits.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </div>
          </div>
        </div>
        <div className="grid content-start gap-4">
          <div>
            <p className="label">Post to</p>
            <div className="flex flex-wrap gap-2">
              {accounts.map((a) => (
                <Chip key={a.id} on={!!picked[a.id]} onClick={() => setPicked((p) => ({ ...p, [a.id]: !p[a.id] }))}>
                  <PlatformIcon platform={a.platform} size={16} /> {a.name}
                </Chip>
              ))}
              {!accounts.length && <a href="#/accounts" className="text-sm font-semibold text-clay-600 hover:underline">Connect a channel first</a>}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="gs-time">Post at</label>
              <input id="gs-time" type="time" className="input w-full" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
            <div>
              <p className="label">At most</p>
              <select className="input w-full" value={maxPerDay} onChange={(e) => setMaxPerDay(Number(e.target.value))}>
                {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} new video{n === 1 ? "" : "s"} a day</option>)}
              </select>
            </div>
          </div>
          <div>
            <p className="label">How often</p>
            <div className="flex flex-wrap gap-2">{CADENCE.map(([h, l]) => <Chip key={h} on={every === h} onClick={() => setEvery(h)}>{l}</Chip>)}</div>
            <p className="mt-1 text-xs text-ink-400">One topic per slot, never more than the daily limit above.</p>
          </div>
          <div>
            <p className="label">Before posting</p>
            <div className="flex flex-wrap gap-2">
              <Chip on={approval === "auto"} onClick={() => setApproval("auto")} title="Post each video as soon as it is made">Post automatically</Chip>
              <Chip on={approval === "review"} onClick={() => setApproval("review")} title="Each video waits here for you to approve it">Hold for my review</Chip>
            </div>
          </div>
          {chosen.some((a) => a.platform === "youtube") && (
            <div>
              <p className="label">On YouTube, posts go</p>
              <div className="flex flex-wrap gap-2">
                <Chip on={privacy === "public"} onClick={() => setPrivacy("public")}>Public at their time</Chip>
                <Chip on={privacy === "unlisted"} onClick={() => setPrivacy("unlisted")}>Unlisted</Chip>
                <Chip on={privacy === "private"} onClick={() => setPrivacy("private")} title="Uploaded as private for you to check and publish">Private, I'll check first</Chip>
              </div>
            </div>
          )}
          {chosen.some((a) => a.platform === "tiktok") && <p className="text-xs text-ink-400">TikTok posts land in your TikTok drafts at their time.</p>}
          <p className="flex items-start gap-2 rounded-xl bg-honey/10 px-3 py-2.5 text-xs text-ink-600">
            <InfoIcon width="14" height="14" className="mt-0.5 shrink-0" />
            <span>Each video uses credits like any Story project. The series pauses itself if you run out, or if two videos in a row fail.</span>
          </p>
          {state.error && <p className="text-sm text-clay-600">{state.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button disabled={state.busy || !nTopics || !chosen.length} onClick={make} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-60">
              {state.busy ? <Spinner width="15" height="15" /> : <FilmIcon width="15" height="15" />} Start series
            </button>
            <button onClick={onCancel} className="btn-ghost px-4 py-2.5 text-sm">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AddTopics({ seriesId, onChange }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const n = countTopics(text);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.updateGenSeries(seriesId, { addTopics: text.split(/\r?\n/) });
      onChange(r); setText(""); setOpen(false);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  if (!open) return <button onClick={() => setOpen(true)} className="btn-ghost px-3 py-1.5 text-xs"><PlusIcon width="13" height="13" /> Add topics</button>;
  return (
    <div className="mt-3 rounded-xl bg-cream-50 p-3">
      <textarea className="input min-h-[80px] w-full resize-y text-sm" value={text} onChange={(e) => setText(e.target.value)} placeholder="One topic per line" />
      {err && <p className="mt-2 text-xs text-clay-600">{err}</p>}
      <div className="mt-2 flex items-center gap-2">
        <button disabled={busy || !n} onClick={save} className="btn-primary px-4 py-1.5 text-xs disabled:opacity-60">{busy ? <Spinner width="12" height="12" /> : null} Add {n || ""}</button>
        <button onClick={() => { setOpen(false); setText(""); }} className="btn-ghost px-3 py-1.5 text-xs">Cancel</button>
      </div>
    </div>
  );
}

function SeriesCard({ s, accounts, onChange, onRemoved }) {
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const act = async (what, fn) => {
    setBusy(what); setErr(null);
    try { const r = await fn(); if (r?.id) onChange(r); } catch (e) { setErr(e.message); } finally { setBusy(null); }
  };
  const on = s.status === "active";
  const done = s.status === "done";
  const names = s.post.accountIds.map((id) => accounts.find((a) => a.id === id)).filter(Boolean);
  const badge = done ? ["Finished", "bg-cream-100 text-ink-500"] : on ? ["On", "bg-pine-100 text-pine"] : ["Paused", "bg-cream-100 text-ink-500"];
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${on ? "bg-pine-100 text-pine" : "bg-cream-100 text-ink-400"}`}><FilmIcon width="18" height="18" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-bold">{s.name}</h3>
            <span className={`badge border-transparent ${badge[1]}`}>{badge[0]}</span>
          </div>
          <p className="mt-0.5 text-xs text-ink-400">
            {STORY_STYLES.find(([k]) => k === s.settings.style)?.[1] || "Story"}
            {" · "}{CADENCE.find(([h]) => h === s.schedule.everyHours)?.[1].toLowerCase()}
            {" · "}{names.map((a) => a.name).join(", ") || "no channel connected"}
            {" · "}{s.topicsLeft} of {s.topicsTotal} topic{s.topicsTotal === 1 ? "" : "s"} left
            {s.nextRunAt ? ` · next ${when(s.nextRunAt)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button disabled={!!busy || done} onClick={() => act("toggle", () => api.updateGenSeries(s.id, { status: on ? "paused" : "active" }))} className="btn-ghost px-3 py-1.5 text-xs disabled:opacity-50">
            {on ? "Pause" : "Turn on"}
          </button>
          <ConfirmAction title="Delete this series?" body="Videos it already scheduled stay on Publishing, where you can cancel them." confirmLabel="Delete"
            onConfirm={() => act("delete", async () => { await api.deleteGenSeries(s.id); onRemoved(s.id); })} busy={busy === "delete"}
            buttonClass="px-2 text-xs font-semibold text-ink-400 hover:text-magenta">Delete</ConfirmAction>
        </div>
      </div>
      {(s.lastError || err) && <p className="mt-3 rounded-xl bg-magenta-100/60 px-3 py-2 text-xs text-magenta">{err || s.lastError}</p>}
      <div className="mt-4">
        {s.runs.length ? (
          <ul className="divide-y divide-line rounded-xl bg-cream-50">
            {s.runs.slice(0, 8).map((r) => (
              <li key={r.id || r.projectId || r.at} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <span className={`badge border-transparent ${RUN[r.status]?.[1] || ""}`}>{r.status === "making" && <Spinner width="10" height="10" />}{RUN[r.status]?.[0] || r.status}</span>
                <span className="min-w-0 flex-1 truncate" title={r.topic}>{r.topic}</span>
                <span className="shrink-0 text-xs text-ink-400">
                  {r.status === "scheduled" ? `${r.posts} post${r.posts === 1 ? "" : "s"}${r.firstPostAt ? `, ${ago(r.firstPostAt)}` : ""}` : r.note || ago(r.at)}
                </span>
                {r.status === "review" && (
                  <span className="flex shrink-0 items-center gap-1">
                    <button disabled={!!busy} onClick={() => act(`ok-${r.id}`, () => api.reviewGenSeries(s.id, r.id, true))} className="btn-primary px-3 py-1 text-xs disabled:opacity-60">
                      {busy === `ok-${r.id}` ? <Spinner width="11" height="11" /> : <CheckIcon width="11" height="11" />} Approve
                    </button>
                    <button disabled={!!busy} onClick={() => act(`no-${r.id}`, () => api.reviewGenSeries(s.id, r.id, false))} className="btn-ghost px-2 py-1 text-xs">Skip</button>
                  </span>
                )}
                {r.projectId && <a href={`#/p/${r.projectId}`} className="shrink-0 text-xs font-semibold text-clay-600 hover:underline">Open</a>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-cream-50 px-3 py-3 text-sm text-ink-500">
            {on ? `Next video starts ${s.nextRunAt ? when(s.nextRunAt) : "soon"}.` : "Turn the series on to start making videos."}
          </p>
        )}
        <div className="mt-3"><AddTopics seriesId={s.id} onChange={onChange} /></div>
      </div>
    </div>
  );
}

export default function SeriesView() {
  const [list, setList] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [kits, setKits] = useState([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.genSeries().then(setList).catch((e) => { setError(e.message); setList([]); });
    api.accounts().then((d) => setAccounts((d.accounts || []).filter((a) => a.status === "ok"))).catch(() => {});
    api.brandKits().then(({ kits: k }) => setKits(k || [])).catch(() => {});
  }, []);
  // Keep the run list fresh while the page is open.
  useEffect(() => {
    const t = setInterval(() => api.genSeries().then(setList).catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Series</h1>
          <p className="mt-1 text-sm text-ink-500">A list of topics on a schedule. RinDrow writes, narrates and posts a new Story video for each one.</p>
        </div>
        {!adding && list && list.length < 3 && (
          <button onClick={() => setAdding(true)} className="btn-primary px-5 py-2.5 text-sm"><PlusIcon width="16" height="16" /> New series</button>
        )}
      </div>
      {error && <p className="mb-4 text-sm text-clay-600">{error}</p>}
      {adding && <NewSeries accounts={accounts} kits={kits} onCancel={() => setAdding(false)} onMade={(s) => { setList((l) => [s, ...(l || [])]); setAdding(false); }} />}
      {!list && <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>}
      {list && !list.length && !adding && (
        <div className="card flex flex-col items-center p-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-clay-100 text-clay"><FilmIcon width="26" height="26" /></span>
          <h2 className="mt-5 text-xl font-bold">Turn a topic list into a channel</h2>
          <p className="mt-2 max-w-md text-sm text-ink-500">Paste your topics, pick a style and a schedule, and RinDrow posts a fresh narrated video at your chosen pace. Great for daily facts, tips or explainers.</p>
          <ul className="mt-4 grid gap-1.5 text-left text-sm text-ink-600">
            {["One video per slot, written and narrated for you", "Post automatically, or hold each for your review", "Pauses itself if credits run out"].map((x) => (
              <li key={x} className="flex items-center gap-2"><CheckIcon width="14" height="14" className="text-pine" /> {x}</li>
            ))}
          </ul>
          <button onClick={() => setAdding(true)} className="btn-primary mt-6 px-6 py-3 text-sm"><PlusIcon width="16" height="16" /> New series</button>
        </div>
      )}
      <div className="grid gap-4">
        {(list || []).map((s) => (
          <SeriesCard key={s.id} s={s} accounts={accounts}
            onChange={(next) => setList((l) => l.map((x) => (x.id === next.id ? next : x)))}
            onRemoved={(id) => setList((l) => l.filter((x) => x.id !== id))} />
        ))}
      </div>
      {list && list.length > 0 && (
        <p className="mt-6 flex items-start gap-2 text-xs text-ink-400">
          <InfoIcon width="14" height="14" className="mt-px shrink-0" />
          Scheduled videos appear on Publishing, where you can cancel any of them. Choose "Hold for my review" to approve each video before it posts.
        </p>
      )}
    </div>
  );
}
