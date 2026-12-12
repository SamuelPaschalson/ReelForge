import { useEffect, useState } from "react";
import { api } from "../api.js";
import PlatformIcon from "../components/PlatformIcon.jsx";
import ConfirmAction from "../components/ConfirmAction.jsx";
import { BoltIcon, CheckIcon, InfoIcon, PlusIcon, RefreshIcon, Spinner } from "../components/Icons.jsx";

const CADENCE = [[12, "Twice a day"], [24, "Every day"], [48, "Every 2 days"], [168, "Every week"]];
const STYLES = [["bold_center", "Bold pop"], ["karaoke", "Karaoke"], ["clean_lower", "Clean lower"], ["boxed", "Boxed"], ["bold_yellow", "Bold yellow"], ["neon", "Neon"], ["minimal", "Minimal"], ["impact", "Impact"]];
const PART_LENGTHS = [[60, "1 min"], [90, "1:30"], [120, "2 min"], [180, "3 min"]];
const RUN = {
  waiting: ["Waiting", "bg-cream-100 text-ink-600"],
  making: ["Making clips", "bg-clay-100 text-clay-600"],
  scheduled: ["Scheduled", "bg-pine-100 text-pine"],
  failed: ["Skipped", "bg-magenta-100 text-magenta"],
};
const when = (t) => new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

function Chip({ on, onClick, children, title }) {
  return <button type="button" title={title} onClick={onClick} className={`chip ${on ? "chip-on" : "chip-off"}`}>{children}</button>;
}

function NewAutopilot({ accounts, kits, onMade, onCancel }) {
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState("clips");
  const [perVideo, setPerVideo] = useState(3);
  const [partLen, setPartLen] = useState(90);
  const [picked, setPicked] = useState(() => (accounts.length === 1 ? { [accounts[0].id]: true } : {}));
  const [time, setTime] = useState("18:00");
  const [every, setEvery] = useState(24);
  const [privacy, setPrivacy] = useState("public");
  const [captionStyle, setCaptionStyle] = useState("bold_center");
  const [kit, setKit] = useState("none");
  const [creator, setCreator] = useState(() => localStorage.getItem("rf_creator") || "");
  const [maxPerDay, setMaxPerDay] = useState(1);
  const [latest, setLatest] = useState(true);
  const [rights, setRights] = useState(false);
  const [state, setState] = useState({ busy: false, error: null });
  const chosen = accounts.filter((a) => picked[a.id]);

  const make = async () => {
    setState({ busy: true, error: null });
    const [h, m] = time.split(":").map(Number);
    const anchor = new Date(); anchor.setHours(h || 0, m || 0, 0, 0);
    try {
      const ap = await api.createAutopilot({
        url, mode, perVideo, maxPerDay, everyHours: every, anchor: anchor.toISOString(), privacy, rights, startWithLatest: latest,
        accountIds: chosen.map((a) => a.id), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        settings: { aspect: "9:16", captionStyle, brandKitId: kit, creator: creator.trim() || undefined, hookTitle: true, coldOpen: mode === "clips",
          ...(mode === "parts" ? { partLen, partLabel: false } : {}) },
      });
      onMade(ap);
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };

  return (
    <div className="card mb-6 animate-fade-up p-5 sm:p-6">
      <h2 className="font-display text-lg font-bold">New autopilot</h2>
      <p className="mt-1 text-sm text-ink-500">Every time the channel uploads, RinDrow makes the clips and posts them on your schedule. It checks about every 20 minutes.</p>
      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <div>
            <label className="label" htmlFor="ap-url">Watch this YouTube channel or playlist</label>
            <input id="ap-url" className="input w-full" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/@yourchannel" />
          </div>
          <div>
            <p className="label">Make</p>
            <div className="flex flex-wrap gap-2">
              <Chip on={mode === "clips"} onClick={() => setMode("clips")} title="The best moments of each video">Best clips</Chip>
              <Chip on={mode === "parts"} onClick={() => setMode("parts")} title="The whole video, split into parts posted in order">The whole video in parts</Chip>
            </div>
          </div>
          {mode === "clips" ? (
            <div>
              <p className="label">Clips to post from each video</p>
              <div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 6].map((n) => <Chip key={n} on={perVideo === n} onClick={() => setPerVideo(n)}>{n}</Chip>)}</div>
              <p className="mt-1 text-xs text-ink-400">RinDrow makes about twice as many and posts the strongest.</p>
            </div>
          ) : (
            <div>
              <p className="label">Length of each part</p>
              <div className="flex flex-wrap gap-2">{PART_LENGTHS.map(([s, l]) => <Chip key={s} on={partLen === s} onClick={() => setPartLen(s)}>{l}</Chip>)}</div>
              <p className="mt-1 text-xs text-ink-400">Each part opens on its own hook, not "Part 3 of 7".</p>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="label">Captions</p>
              <select className="input w-full" value={captionStyle} onChange={(e) => setCaptionStyle(e.target.value)}>
                {STYLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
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
          <div>
            <label className="label" htmlFor="ap-creator">Creator name in the files</label>
            <input id="ap-creator" className="input w-full" maxLength={80} value={creator} onChange={(e) => setCreator(e.target.value)} placeholder="e.g. your channel name" />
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
              <label className="label" htmlFor="ap-time">Post at</label>
              <input id="ap-time" type="time" className="input w-full" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
            <div>
              <p className="label">At most</p>
              <select className="input w-full" value={maxPerDay} onChange={(e) => setMaxPerDay(Number(e.target.value))}>
                {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} new video{n === 1 ? "" : "s"} a day</option>)}
              </select>
            </div>
          </div>
          <div>
            <p className="label">Then</p>
            <div className="flex flex-wrap gap-2">{CADENCE.map(([h, l]) => <Chip key={h} on={every === h} onClick={() => setEvery(h)}>{l}</Chip>)}</div>
            <p className="mt-1 text-xs text-ink-400">Posts queue up at this pace, so a long video never floods your channel in one day.</p>
          </div>
          {chosen.some((a) => a.platform === "youtube") && (
            <div>
              <p className="label">On YouTube, posts go</p>
              <div className="flex flex-wrap gap-2">
                <Chip on={privacy === "public"} onClick={() => setPrivacy("public")}>Public at their time</Chip>
                <Chip on={privacy === "private"} onClick={() => setPrivacy("private")} title="Uploaded as private for you to check and publish">Private, I'll check first</Chip>
              </div>
            </div>
          )}
          {chosen.some((a) => a.platform === "tiktok") && <p className="text-xs text-ink-400">TikTok posts land in your TikTok drafts at their time.</p>}
          <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-600">
            <input type="checkbox" checked={latest} onChange={(e) => setLatest(e.target.checked)} className="h-4 w-4 accent-[#6c47ff]" />
            Also make the channel's newest video now
          </label>
          <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-honey/10 px-3 py-2.5 text-xs text-ink-600">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#6c47ff]" />
            <span><b className="text-ink">This is my channel, or I have permission to clip and repost it.</b> Each video uses credits like any project; autopilot pauses itself if you run out.</span>
          </label>
          {state.error && <p className="text-sm text-clay-600">{state.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button disabled={state.busy || !url.trim() || !chosen.length || !rights} onClick={make} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-60">
              {state.busy ? <Spinner width="15" height="15" /> : <BoltIcon width="15" height="15" />} Turn on autopilot
            </button>
            <button onClick={onCancel} className="btn-ghost px-4 py-2.5 text-sm">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AutopilotCard({ ap, accounts, onChange, onRemoved }) {
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const act = async (what, fn) => {
    setBusy(what); setErr(null);
    try { const r = await fn(); if (r?.id) onChange(r); } catch (e) { setErr(e.message); } finally { setBusy(null); }
  };
  const on = ap.status === "active";
  const names = ap.post.accountIds.map((id) => accounts.find((a) => a.id === id)).filter(Boolean);
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${on ? "bg-pine-100 text-pine" : "bg-cream-100 text-ink-400"}`}><BoltIcon width="18" height="18" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-bold">{ap.name}</h3>
            <span className={`badge border-transparent ${on ? "bg-pine-100 text-pine" : "bg-cream-100 text-ink-500"}`}>{on ? "On" : "Paused"}</span>
          </div>
          <p className="mt-0.5 text-xs text-ink-400">
            {ap.mode === "parts" ? "Whole videos in parts" : `${ap.post.perVideo} best clip${ap.post.perVideo === 1 ? "" : "s"} per video`}
            {" · "}{CADENCE.find(([h]) => h === ap.post.everyHours)?.[1].toLowerCase()}
            {" · "}{names.map((a) => a.name).join(", ") || "no channel connected"}
            {ap.lastCheckAt ? ` · checked ${ago(ap.lastCheckAt)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button disabled={!!busy} onClick={() => act("check", () => api.checkAutopilot(ap.id))} className="btn-ghost px-3 py-1.5 text-xs">
            <RefreshIcon width="13" height="13" className={busy === "check" ? "animate-spin" : ""} /> Check now
          </button>
          <button disabled={!!busy} onClick={() => act("toggle", () => api.updateAutopilot(ap.id, { status: on ? "paused" : "active" }))} className="btn-ghost px-3 py-1.5 text-xs">
            {on ? "Pause" : "Turn on"}
          </button>
          <ConfirmAction title="Delete this autopilot?" body="Posts it already scheduled stay on Publishing, where you can cancel them." confirmLabel="Delete"
            onConfirm={() => act("delete", async () => { await api.deleteAutopilot(ap.id); onRemoved(ap.id); })} busy={busy === "delete"}
            buttonClass="px-2 text-xs font-semibold text-ink-400 hover:text-magenta">Delete</ConfirmAction>
        </div>
      </div>
      {(ap.lastError || err) && <p className="mt-3 rounded-xl bg-magenta-100/60 px-3 py-2 text-xs text-magenta">{err || ap.lastError}</p>}
      <div className="mt-4">
        {ap.runs.length ? (
          <ul className="divide-y divide-line rounded-xl bg-cream-50">
            {ap.runs.slice(0, 8).map((r) => (
              <li key={r.videoId} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <span className={`badge border-transparent ${RUN[r.status]?.[1] || ""}`}>{r.status === "making" && <Spinner width="10" height="10" />}{RUN[r.status]?.[0] || r.status}</span>
                <span className="min-w-0 flex-1 truncate" title={r.title}>{r.title || r.videoId}</span>
                <span className="shrink-0 text-xs text-ink-400">
                  {r.status === "scheduled" ? `${r.posts} post${r.posts === 1 ? "" : "s"}, first ${when(r.firstPostAt)}` : r.note || ago(r.at)}
                </span>
                {r.projectId && <a href={`#/p/${r.projectId}`} className="shrink-0 text-xs font-semibold text-clay-600 hover:underline">Open</a>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-cream-50 px-3 py-3 text-sm text-ink-500">Waiting for the next upload on {ap.source.title}.</p>
        )}
      </div>
    </div>
  );
}

export default function AutopilotView() {
  const [list, setList] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [kits, setKits] = useState([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.autopilots().then(setList).catch((e) => { setError(e.message); setList([]); });
    api.accounts().then((d) => setAccounts((d.accounts || []).filter((a) => a.status === "ok"))).catch(() => {});
    api.brandKits().then(({ kits: k }) => setKits(k || [])).catch(() => {});
  }, []);
  // Keep the run list fresh while the page is open.
  useEffect(() => {
    const t = setInterval(() => api.autopilots().then(setList).catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Autopilot</h1>
          <p className="mt-1 text-sm text-ink-500">Your channel uploads, RinDrow clips it and posts on schedule. Nothing to click.</p>
        </div>
        {!adding && list && list.length < 3 && (
          <button onClick={() => setAdding(true)} className="btn-primary px-5 py-2.5 text-sm"><PlusIcon width="16" height="16" /> New autopilot</button>
        )}
      </div>
      {error && <p className="mb-4 text-sm text-clay-600">{error}</p>}
      {adding && <NewAutopilot accounts={accounts} kits={kits} onCancel={() => setAdding(false)} onMade={(ap) => { setList((l) => [ap, ...(l || [])]); setAdding(false); }} />}
      {!list && <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>}
      {list && !list.length && !adding && (
        <div className="card flex flex-col items-center p-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-clay-100 text-clay"><BoltIcon width="26" height="26" /></span>
          <h2 className="mt-5 text-xl font-bold">Put a channel on autopilot</h2>
          <p className="mt-2 max-w-md text-sm text-ink-500">Link your podcast or show's YouTube channel. Each new episode becomes clips with captions and hooks, posted to your channels at the times you pick.</p>
          <ul className="mt-4 grid gap-1.5 text-left text-sm text-ink-600">
            {["Checks for new uploads about every 20 minutes", "Posts at a steady pace, never all at once", "Skips near-duplicates, pauses itself if credits run out"].map((x) => (
              <li key={x} className="flex items-center gap-2"><CheckIcon width="14" height="14" className="text-pine" /> {x}</li>
            ))}
          </ul>
          <button onClick={() => setAdding(true)} className="btn-primary mt-6 px-6 py-3 text-sm"><PlusIcon width="16" height="16" /> New autopilot</button>
        </div>
      )}
      <div className="grid gap-4">
        {(list || []).map((ap) => (
          <AutopilotCard key={ap.id} ap={ap} accounts={accounts}
            onChange={(next) => setList((l) => l.map((x) => (x.id === next.id ? next : x)))}
            onRemoved={(id) => setList((l) => l.filter((x) => x.id !== id))} />
        ))}
      </div>
      {list && list.length > 0 && (
        <p className="mt-6 flex items-start gap-2 text-xs text-ink-400">
          <InfoIcon width="14" height="14" className="mt-px shrink-0" />
          Scheduled posts appear on Publishing, where you can cancel any of them. Turn on "Private, I'll check first" to approve each YouTube post yourself.
        </p>
      )}
    </div>
  );
}
