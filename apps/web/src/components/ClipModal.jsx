import { useEffect, useMemo, useRef, useState } from "react";
import {
  XIcon, CheckIcon, DownloadIcon, TargetIcon, InfoIcon, ShareIcon, CaptionsIcon, CopyIcon, ArrowRight, Spinner, CalendarIcon, ExternalIcon, CpuIcon,
} from "./Icons.jsx";
import { navigate } from "../router.js";

// "Write with AI": the user's connected AIs write the post from what's said in the clip.
const AI_NAMES = { anthropic: "Claude", gemini: "Gemini" };
function AiWriter({ projectId, clip, platform, onWritten }) {
  const { workspace } = useAuth();
  const providers = Object.entries(workspace?.ai?.providers || {}).filter(([, p]) => p?.configured).map(([id]) => id);
  const preferred = workspace?.ai?.preferred;
  const [pick, setPick] = useState(providers.includes(preferred) ? preferred : providers[0]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  if (!providers.length) {
    return (
      <p className="flex flex-wrap items-center gap-1.5 rounded-xl bg-cream-100 px-3 py-2 text-xs text-ink-500">
        <InfoIcon width="14" height="14" className="shrink-0 text-clay" /> Drafted from what's said in this clip.
        <button type="button" onClick={() => navigate("/settings")} className="font-bold text-clay-600 hover:underline">Connect an AI key</button> to write it with AI.
      </p>
    );
  }
  async function write() {
    setBusy(true);
    setErr(null);
    try {
      onWritten(await api.aiCopy(projectId, clip.id, { provider: pick, platform }), AI_NAMES[pick] || "AI");
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-2xl border border-clay/20 bg-clay-100/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={write} disabled={busy}
          className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-clay px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-clay-600 disabled:cursor-wait disabled:opacity-70">
          {busy ? <Spinner width="15" height="15" /> : <CpuIcon width="15" height="15" />} {busy ? "Writing…" : "Write with AI"}
        </button>
        {providers.length > 1 && (
          <div role="radiogroup" aria-label="AI to use" className="flex rounded-full bg-white/70 p-0.5 ring-1 ring-line">
            {providers.map((id) => (
              <button key={id} type="button" role="radio" aria-checked={pick === id} disabled={busy} onClick={() => setPick(id)}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${pick === id ? "bg-ink text-white" : "text-ink-500 hover:text-ink"}`}>{AI_NAMES[id] || id}</button>
            ))}
          </div>
        )}
        {providers.length === 1 && <span className="text-xs text-ink-500">with {AI_NAMES[providers[0]] || providers[0]}</span>}
      </div>
      <p className="mt-2 text-xs text-ink-500">Three titles to pick from, thumbnail text, caption, hashtags and tags from what's said in this clip. You can edit everything after.</p>
      {err && <p className="mt-2 text-xs font-semibold text-magenta">{err}</p>}
    </div>
  );
}
// Title pack: three titles with different angles to pick from, plus short text for the thumbnail.
function TitlePack({ pack, current, onPick }) {
  const [copied, setCopied] = useState(null);
  function copy(t) {
    navigator.clipboard?.writeText(t).then(() => { setCopied(t); setTimeout(() => setCopied(null), 1500); }, () => {});
  }
  return (
    <div className="rounded-2xl bg-cream-100 p-3">
      {pack.titles.length > 0 && (
        <>
          <p className="text-xs font-bold text-ink">Pick a title{pack.lane ? ` for ${pack.lane}` : ""}</p>
          <div className="mt-2 grid gap-1.5">
            {pack.titles.map((t) => {
              const on = current === t.title;
              return (
                <button key={t.title} type="button" onClick={() => onPick(t.title)} aria-pressed={on}
                  className={`flex cursor-pointer items-start gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors ${on ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-line hover:ring-clay/40"}`}>
                  <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${on ? "bg-white text-ink" : "ring-1 ring-line"}`}>
                    {on && <CheckIcon width="11" height="11" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{t.title}</span>
                    {t.angle && <span className={`block text-xs ${on ? "text-white/70" : "text-ink-500"}`}>{t.angle}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {pack.thumbnail.length > 0 && (
        <>
          <p className="mt-3 text-xs font-bold text-ink">Thumbnail text</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {pack.thumbnail.map((t) => (
              <button key={t} type="button" onClick={() => copy(t)} title="Copy"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-ink ring-1 ring-line hover:ring-clay/40">
                {copied === t ? <CheckIcon width="12" height="12" className="text-pine" /> : <CopyIcon width="12" height="12" />} {t}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-ink-500">A few big words on the thumbnail. Click one to copy it.</p>
        </>
      )}
      {!pack.lane && (
        <p className="mt-3 text-xs text-ink-500">
          Set your niche on <button type="button" onClick={() => navigate("/trends")} className="font-bold text-clay-600 hover:underline">Trends</button> and titles will fit your channel.
        </p>
      )}
    </div>
  );
}
import { api, newIdempotencyKey, useLiveEvents, withToken } from "../api.js";
import { gatedDownload, requireAccount, useAuth } from "../auth.js";
import { fmtDuration } from "./ClipCard.jsx";
import PlatformIcon from "./PlatformIcon.jsx";
import { draftPost } from "../postDraft.js";
import VideoPlayer from "./VideoPlayer.jsx";
import ClipEditor from "./ClipEditor.jsx";
import { LanguageSelect } from "./Uploader.jsx";
import { PlatformBadge, PublishStatus } from "../views/PublishingView.jsx";

// "clip_03" -> 3; untitled clips get "Clip 3" plus their opening words.
export function clipNumber(clip) {
  const n = parseInt(String(clip?.id || "").replace(/\D/g, ""), 10);
  return Number.isFinite(n) ? n : null;
}
export function clipTitle(clip) {
  if (clip?.title) return clip.title;
  const n = clipNumber(clip);
  const words = (clip?.transcript || "").trim().split(/\s+/).filter(Boolean);
  const lead = words.slice(0, 7).join(" ");
  return `${n ? `Clip ${n}` : "Clip"}${lead ? `: “${lead}${words.length > 7 ? "…" : ""}”` : ""}`;
}

const TABS = [
  ["details", "Details", <svg key="d" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>],
  ["edit", "Edit", <svg key="e" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></svg>],
  ["publish", "Publish", <ShareIcon key="p" width="16" height="16" />],
];

const PRIVACY_LABELS = {
  public: "Public", unlisted: "Unlisted", private: "Private",
  SELF_ONLY: "Only me", MUTUAL_FOLLOW_FRIENDS: "Friends", FOLLOWER_OF_CREATOR: "Followers", PUBLIC_TO_EVERYONE: "Everyone",
};
const PRIVACY = {
  youtube: ["private", "unlisted", "public"],
  tiktok: ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"],
};

// Subtitles in the original language, or translated by AI on demand (cached,
// so the second download in a language is instant).
function SubtitleDownload({ clip, projectId }) {
  const { workspace } = useAuth();
  const [lang, setLang] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const llm = !!workspace?.llm;

  async function go() {
    setErr(null);
    if (!lang) return gatedDownload(withToken(clip.srtUrl), "Create a free account to download subtitles");
    try {
      await requireAccount("Create a free account to download translated subtitles");
    } catch {
      return null;
    }
    setBusy(true);
    try {
      await api.translate(projectId, lang, clip.id);
      return gatedDownload(withToken(`${clip.srtUrl}?lang=${lang}`));
    } catch (e) {
      setErr(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-line bg-cream-50 p-3">
      <p className="label flex items-center gap-1.5"><CaptionsIcon width="13" height="13" /> Subtitles (.srt)</p>
      <div className="flex flex-wrap gap-2">
        <LanguageSelect value={lang} onChange={setLang} languages={llm ? workspace?.languages : {}} className="min-w-0 flex-1 py-2.5 text-sm" />
        <button type="button" onClick={go} disabled={busy} className="btn-ghost shrink-0">
          {busy ? <Spinner width="15" height="15" /> : <DownloadIcon width="15" height="15" />}
          {busy ? "Translating…" : "Download"}
        </button>
      </div>
      {!llm && <p className="mt-1.5 text-xs text-ink-400">Subtitle translation is currently unavailable. Original-language subtitles are ready to download.</p>}
      {err && <p className="mt-1.5 text-xs font-medium text-magenta">{err}</p>}
    </div>
  );
}

function Details({ clip, projectId }) {
  const [copied, setCopied] = useState(false);
  const fmtT = (s) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  };
  return (
    <div className="space-y-4 text-sm">
      {clip.summary && (
        <div className="rounded-xl border border-line bg-cream-50 p-3">
          <p className="label flex items-center gap-1 text-ink-500"><InfoIcon width="12" height="12" /> What this clip is about</p>
          <p className="text-ink-600">{clip.summary}</p>
        </div>
      )}
      {clip.reason && (
        <div className="rounded-xl border border-clay/20 bg-clay-100/60 p-3">
          <p className="label flex items-center gap-1 text-clay-600"><TargetIcon width="12" height="12" /> Why the model chose this clip</p>
          <p className="text-ink-600">{clip.reason}</p>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 text-center">
        {[["Virality", clip.score != null ? Math.round(clip.score * 100) : "n/a"], ["Length", fmtDuration(clip.duration)], ["From", `${fmtT(clip.start)} to ${fmtT(clip.end)}`]].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-line bg-cream-50 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-400">{k}</p>
            <p className="mt-0.5 font-medium tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <p className="-mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-ink-400">
        <InfoIcon width="13" height="13" className="mt-0.5 shrink-0" />
        <span>Score rates how well a clip stands on its own (a strong opening, a complete thought, a clean cut). It doesn't predict views: any clip can be the one that takes off.</span>
      </p>
      {(clip.description || clip.hashtags?.length > 0) && (
        <div>
          <p className="label">Suggested caption</p>
          <p className="text-ink-600">{clip.description} <span className="text-pine">{clip.hashtags?.join(" ")}</span></p>
          <button className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-clay" onClick={() => copy(`${clip.title || ""}\n\n${clip.description || ""}\n\n${(clip.hashtags || []).join(" ")}`.trim())}>
            <CopyIcon width="13" height="13" /> {copied ? "Copied!" : "Copy caption"}
          </button>
        </div>
      )}
      {clip.transcript && (
        <div>
          <p className="label">Transcript</p>
          <p className="max-h-32 overflow-auto rounded-xl border border-line bg-cream-50 p-3 leading-relaxed text-ink-600">{clip.transcript}</p>
        </div>
      )}
      {clip.warnings?.length > 0 && <p className="rounded-xl bg-honey/20 p-3 text-xs text-ink-600">Note: {clip.warnings.join("; ")}</p>}
      {clip.filler && (
        <p className="rounded-xl border border-honey/40 bg-honey/10 p-3 text-xs font-medium text-ink-600">
          <b className="text-ink">Extra pick.</b> Added because you asked for the full count, so it was chosen by timing rather than story. A lower score isn't a verdict: post it and let your audience decide.
        </p>
      )}
      <button type="button" onClick={() => gatedDownload(withToken(clip.downloadUrl))} className="btn-primary w-full px-5 py-3 text-sm"><DownloadIcon width="16" height="16" /> Download MP4</button>
      <SubtitleDownload clip={clip} projectId={projectId} />
    </div>
  );
}

// Each platform's rules for this clip (mirrors the server's preflight), so the
// panel warns before posting instead of failing after an upload.
function platformRule(platform, clip) {
  const d = Number(clip.duration) || 0;
  const len = d >= 60 ? `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, "0")}` : `${Math.round(d)}s`;
  if (d && d < 3) return "Clips need to be at least 3 seconds long to post.";
  if (platform === "facebook" && d > 90) return `Facebook Reels can be up to 90 seconds; this clip is ${len}. Trim it in the Edit tab first.`;
  if (platform === "facebook" && clip.aspect && clip.aspect !== "9:16") return "Facebook Reels must be vertical (9:16). Restyle this clip to 9:16 first.";
  if (platform === "instagram" && d > 900) return `Instagram Reels can be up to 15 minutes; this clip is ${len}.`;
  if (platform === "tiktok" && d > 600) return `TikTok uploads from apps can be up to 10 minutes; this clip is ${len}.`;
  return null;
}

// Platform errors in plain words (older posts may still carry the raw text).
function plainError(m = "") {
  if (/exceeded the number of videos|uploadLimitExceeded/i.test(m)) {
    return "YouTube's daily upload limit for this channel is reached. Verify the channel at youtube.com/verify to raise it, or try again in about 24 hours.";
  }
  if (/quota/i.test(m)) return "Today's YouTube upload allowance is used up. Try again tomorrow.";
  return m || "Something went wrong while posting.";
}

// Before posting a recap: a plain heads-up about claims, with the score and where the dispute text lives.
function RecapHeadsUp({ projectId, onClose }) {
  const [r, setR] = useState(null);
  const [gone, setGone] = useState(() => localStorage.getItem("rf_recap_headsup") === "1");
  // the user says whether this channel earns (or wants to earn) from ads; remembered on this device
  const [ypp, setYpp] = useState(() => localStorage.getItem("rf_channel_ypp") === "1");
  useEffect(() => { api.fairUse(projectId).then(setR).catch(() => {}); }, [projectId]);
  const commentary = !!r?.stats?.commentary;
  const setYppSaved = (v) => { setYpp(v); localStorage.setItem("rf_channel_ypp", v ? "1" : "0"); };
  if (gone && !(ypp && r && !commentary)) return null;
  return (
    <div className="relative rounded-2xl bg-honey/10 p-3.5 pr-10 text-xs text-ink-600">
      <button type="button" aria-label="Got it" title="Got it"
        onClick={() => { localStorage.setItem("rf_recap_headsup", "1"); setGone(true); }}
        className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full text-ink-400 transition hover:bg-honey/20 hover:text-ink">
        <XIcon width="14" height="14" />
      </button>
      <p className="flex items-center gap-1.5 font-display text-sm font-bold text-ink">
        <InfoIcon width="15" height="15" className="text-[#9a5a00]" /> Before you post a recap
      </p>
      <p className="mt-1">
        Film and TV owners usually claim recaps of their content: matching systems like YouTube's Content ID find the footage, however much commentary there is.
        A claim usually means ads go to the owner or the video is blocked in some countries; it isn't a strike.
        {r ? <> Film is on screen for <b className="text-ink">{Math.round((r.stats?.film_on_screen ?? 1) * 100)}%</b> of this recap.</> : null}
      </p>
      <label className="mt-2 flex cursor-pointer items-center gap-2 font-medium text-ink">
        <input type="checkbox" checked={ypp} onChange={(e) => setYppSaved(e.target.checked)} className="h-4 w-4 accent-[#6c47ff]" />
        This channel is in, or applying to, the YouTube Partner Program
      </label>
      {ypp && r && !commentary && (
        <p className="mt-2 rounded-xl bg-magenta-100 px-3 py-2 text-ink-600">
          <b>Think twice before posting this one there.</b> A claimed recap earns for the owner, not you, and channels made mostly of film footage
          are often turned down for ads as "reused content". For a channel that should earn, make it again in the <b>Commentary</b> style:
          film stays under a fifth of the video and the rest is your own scenes. You can still post it if you choose.
        </p>
      )}
      <p className="mt-1">
        If a claim comes in, use the dispute text in the recap's{" "}
        <button type="button" className="font-semibold text-clay-600 hover:underline" onClick={() => {
          onClose?.();
          setTimeout(() => window.dispatchEvent(new Event("rf-open-fair-use")), 60);
        }}>How much is yours</button> report (only if you believe the use is fair), and mark the claim on the{" "}
        <a href="#/publishing" className="font-semibold text-clay-600 hover:underline">Publishing page</a> (the "Claim?" button on the post) so you can follow it.
        Posting as private first shows you any claim before anyone sees the video.
      </p>
    </div>
  );
}

// Thumbnail maker: three finished thumbnails (clean frames, big words on a dark fade).
function ThumbMaker({ clip, projectId, suggest, onUse }) {
  const [text, setText] = useState(() => (suggest?.[0] || "").toUpperCase());
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { api.thumbs(projectId, clip.id).then(setList).catch(() => setList([])); }, [projectId, clip.id]);
  useEffect(() => { if (suggest?.[0] && !text) setText(suggest[0].toUpperCase()); }, [suggest]); // eslint-disable-line react-hooks/exhaustive-deps
  async function make() {
    setBusy(true); setErr(null);
    try {
      const others = (suggest || []).map((x) => x.toUpperCase()).filter((x) => x !== text.trim());
      setList(await api.makeThumbs(projectId, clip.id, [text.trim(), ...others].filter(Boolean).slice(0, 3)));
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="rounded-xl bg-cream-50 p-3">
      <p className="text-xs font-semibold text-ink-500">Make a thumbnail</p>
      <p className="text-xs text-ink-400">RinDrow picks three clear frames (a face, sharp, nothing written on them) and puts your words on a dark fade.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input className="input min-w-0 flex-1 py-1.5 text-sm uppercase" maxLength={40} value={text} onChange={(e) => setText(e.target.value)}
          placeholder="2 to 4 big words, e.g. NOBODY SAW THIS" aria-label="Thumbnail words" />
        <button type="button" onClick={make} disabled={busy} className="btn-primary px-3 py-1.5 text-xs">
          {busy ? <Spinner width="12" height="12" /> : null} {busy ? "Making…" : list?.length ? "Make again" : "Make 3 thumbnails"}
        </button>
      </div>
      {suggest?.length > 1 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {suggest.map((s) => <button key={s} type="button" onClick={() => setText(s.toUpperCase())} className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold uppercase text-ink-500 ring-1 ring-line hover:text-ink">{s}</button>)}
        </div>
      )}
      {busy && <p className="mt-2 text-xs text-ink-400">Looking through the clip for the best frames…</p>}
      {list?.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {list.map((th) => (
            <button key={th.n} type="button" onClick={() => onUse(th.n)} disabled={busy} title="Use this thumbnail"
              className="group relative overflow-hidden rounded-lg bg-black ring-2 ring-transparent transition hover:ring-clay">
              <img src={withToken(th.url)} alt={th.text || "Thumbnail"} className={`w-full object-cover ${clip.aspect === "16:9" ? "aspect-video" : "aspect-[9/16]"}`} />
              <span className="absolute inset-x-0 bottom-0 bg-clay/90 py-0.5 text-[10px] font-bold uppercase text-white opacity-0 transition group-hover:opacity-100">Use this</span>
            </button>
          ))}
        </div>
      )}
      {err && <p className="mt-2 text-xs text-clay-600">{err}</p>}
    </div>
  );
}

// Cover for the post: a frame of the clip or the user's own picture.
function CoverPicker({ clip, projectId, suggest }) {
  const [cover, setCover] = useState(clip.cover || null);
  const [open, setOpen] = useState(false);
  const [t, setT] = useState(clip.cover?.t ?? Math.min(1, (clip.duration || 2) / 2));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const vid = useRef(null);
  const fileRef = useRef(null);
  const dur = Math.max(0.5, Number(clip.duration) || 1);
  useEffect(() => { if (vid.current && open) vid.current.currentTime = Math.min(t, dur - 0.05); }, [t, open, dur]);
  const act = async (fn) => {
    setBusy(true); setErr(null);
    try { const r = await fn(); setCover(r && r.kind ? { kind: r.kind, t: r.t, url: r.coverUrl } : null); setOpen(false); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const label = cover ? (cover.kind === "image" ? "Your picture" : cover.kind === "made" ? "Your thumbnail" : `Frame at ${Number(cover.t).toFixed(1)} s`) : "Chosen by the platform";
  return (
    <div className="rounded-2xl border border-line p-3">
      <div className="flex items-center gap-3">
        <div className="h-16 w-10 shrink-0 overflow-hidden rounded-lg bg-cream-100">
          {(cover?.url || clip.thumbUrl) && <img src={withToken(cover?.url || clip.thumbUrl)} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">Cover</p>
          <p className="text-xs text-ink-400">{label}</p>
        </div>
        <button type="button" onClick={() => setOpen((v) => !v)} className="btn-ghost px-3 py-1.5 text-xs">{open ? "Close" : cover ? "Change" : "Pick a cover"}</button>
      </div>
      {open && (
        <div className="mt-3 grid animate-fade-up gap-3">
          <ThumbMaker clip={clip} projectId={projectId} suggest={suggest} onUse={(n) => act(() => api.useThumb(projectId, clip.id, n))} />
          <div>
            <p className="mb-1.5 text-xs font-semibold text-ink-500">Or pick a frame</p>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {[0.4, ...[0.2, 0.4, 0.6, 0.8].map((f) => +(dur * f).toFixed(2))].filter((x, i, all) => x < dur && all.indexOf(x) === i).map((x, i) => (
                <button key={x} type="button" onClick={() => setT(x)} title={i === 0 ? "The opening, with your hook title on screen" : `${x.toFixed(1)} s`}
                  className={`relative h-20 w-[46px] shrink-0 overflow-hidden rounded-md bg-black ring-2 transition ${Math.abs(t - x) < 0.03 ? "ring-clay" : "ring-transparent hover:ring-clay-300"}`}>
                  <video src={`${withToken(clip.videoUrl)}#t=${x}`} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" />
                  {i === 0 && <span className="absolute inset-x-0 bottom-0 bg-clay/90 text-[9px] font-bold uppercase text-white">Hook</span>}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-3">
            <video ref={vid} src={withToken(clip.videoUrl)} muted playsInline preload="auto" className="h-40 w-[90px] shrink-0 rounded-lg bg-black object-cover" />
            <div className="grid min-w-0 flex-1 content-start gap-2">
              <label className="text-xs font-semibold text-ink-500" htmlFor={`cov-${clip.id}`}>Slide to the frame you want</label>
              <input id={`cov-${clip.id}`} type="range" min={0} max={dur} step={0.05} value={t} onChange={(e) => setT(Number(e.target.value))} className="w-full accent-[#6c47ff]" />
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => act(() => api.setCoverFrame(projectId, clip.id, t))} className="btn-primary px-3 py-1.5 text-xs">{busy ? <Spinner width="12" height="12" /> : null} Use this frame</button>
                <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="btn-ghost px-3 py-1.5 text-xs">Upload a picture</button>
                {cover && <button type="button" disabled={busy} onClick={() => act(() => api.removeCover(projectId, clip.id))} className="px-2 text-xs font-semibold text-ink-400 hover:text-clay-600">Remove</button>}
              </div>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) act(() => api.uploadCover(projectId, clip.id, f)); }} />
            </div>
          </div>
          {err && <p className="text-xs text-clay-600">{err}</p>}
          <p className="text-xs text-ink-400">
            YouTube uses it as the thumbnail (custom thumbnails need a verified channel; in the Shorts feed YouTube may still show a frame).
            TikTok and Instagram use the chosen frame; with an uploaded picture they pick their own. Pick a frame with a face and the hook on screen.
          </p>
        </div>
      )}
    </div>
  );
}

function PublishPanel({ clip, projectId, sourceTitle, recap, onClose }) {
  const [data, setData] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [selected, setSelected] = useState({});
  // Pre-filled from the AI's suggestions, or drafted from the clip itself.
  const draft = useMemo(() => draftPost(clip, { sourceTitle, aspect: clip.aspect }), [clip, sourceTitle]);
  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.description);
  const [hashtags, setHashtags] = useState(draft.hashtags.join(" "));
  const [ytTags, setYtTags] = useState(draft.tags.join(", "));
  const [writtenBy, setWrittenBy] = useState(null);
  const [pack, setPack] = useState(null); // { titles: [{title, angle}], thumbnail: [string], lane }
  const [undo, setUndo] = useState(null);
  const [privacy, setPrivacy] = useState({ youtube: "private", tiktok: "SELF_ONLY" });
  const [tiktokMode, setTiktokMode] = useState("draft");
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [similar, setSimilar] = useState(false);
  const keyRef = useRef(null);
  const postsRef = useRef(null);
  const hideKey = `rf_posts_hidden_${projectId}_${clip.id}`;
  const [hiddenAt, setHiddenAt] = useState(() => Number(localStorage.getItem(hideKey)) || 0);

  useEffect(() => {
    api.accounts().then((d) => {
      setData(d);
      const ok = (d.accounts || []).filter((a) => a.status === "ok");
      if ((d.accounts || []).length === 1 && ok.length === 1) setSelected({ [ok[0].id]: true }); // one channel: pre-select it
    }).catch((e) => setError(e.message));
    api.publishJobs(projectId).then((all) => setJobs(all.filter((j) => j.clipId === clip.id))).catch(() => {});
  }, [projectId, clip.id]);

  useLiveEvents({
    publish: (j) => j.projectId === projectId && j.clipId === clip.id &&
      setJobs((list) => [j, ...list.filter((x) => x.id !== j.id)].sort((a, b) => b.createdAt - a.createdAt)),
  });

  const accounts = data?.accounts || [];
  const chosen = accounts.filter((a) => selected[a.id]);
  const platforms = useMemo(() => new Set(chosen.map((a) => a.platform)), [chosen]);
  const blocked = chosen.map((a) => [a, platformRule(a.platform, clip)]).filter(([, r]) => r);
  const sendable = chosen.filter((a) => !platformRule(a.platform, clip));

  async function submit(anyway = false) {
    setBusy(true);
    setError(null);
    setSimilar(false);
    keyRef.current ||= newIdempotencyKey(); // a retried click can't double-post
    const tags = hashtags.split(/[\s,]+/).filter(Boolean).map((h) => (h.startsWith("#") ? h : `#${h}`));
    const keywords = ytTags.split(/[,\n]+/).map((s) => s.replace(/^#/, "").trim()).filter(Boolean).slice(0, 20);
    try {
      const created = await api.publish({
        projectId,
        clipId: clip.id,
        targets: sendable.map((a) => ({
          accountId: a.id, title, description, hashtags: tags,
          tags: a.platform === "youtube" ? keywords : undefined,
          privacy: PRIVACY[a.platform] ? privacy[a.platform] : undefined,
          tiktokMode: a.platform === "tiktok" ? tiktokMode : undefined,
          scheduleAt: when ? new Date(when).toISOString() : undefined,
        })),
        ...(anyway ? { allowDuplicate: true } : {}),
        ...(pack?.titles?.find((t) => t.title === title)?.angle ? { titleAngle: pack.titles.find((t) => t.title === title).angle } : {}),
      }, keyRef.current);
      keyRef.current = null;
      setSelected({});
      // Show the new posts right away from the response (live updates refine
      // them), and un-hide the status card if it was dismissed before.
      const fresh = (Array.isArray(created) ? created : created?.jobs || []).filter((j) => j && j.id);
      if (fresh.length) setJobs((list) => [...fresh, ...list.filter((x) => !fresh.some((f) => f.id === x.id))]);
      localStorage.removeItem(hideKey);
      setHiddenAt(0);
      // Status until done, even when the live stream misses an update.
      const poll = (n) => setTimeout(() => {
        api.publishJobs(projectId).then((all) => {
          const mine = (Array.isArray(all) ? all : all?.jobs || []).filter((j) => j.clipId === clip.id);
          setJobs(mine);
          if (n > 0 && mine.some((j) => !["published", "failed", "canceled", "inbox", "scheduled_remote", "scheduled"].includes(j.status))) poll(n - 1);
        }).catch(() => {});
      }, 4000);
      poll(40);
      // Show the result where the eye is: the post status sits at the top.
      requestAnimationFrame(() => postsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e) {
      setError(e.message);
      if (e.code === "similar") { setSimilar(true); keyRef.current = null; }
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="grid place-items-center py-10 text-clay">{error ? <p className="text-sm text-clay-600">{error}</p> : <Spinner width="22" height="22" />}</div>;

  if (!accounts.length) {
    return (
      <div className="flex flex-col items-center px-2 py-8 text-center">
        <div className="flex -space-x-2">
          {["youtube", "tiktok", "instagram", "facebook"].map((p) => <PlatformIcon key={p} platform={p} size={40} className="ring-4 ring-paper" />)}
        </div>
        <h3 className="mt-5 font-display text-xl font-bold">Connect a channel to post</h3>
        <p className="mt-2 max-w-xs text-sm text-ink-500">Link YouTube, TikTok, Instagram or Facebook once, then publish or schedule this clip in a click.</p>
        <a href="#/accounts" className="btn-primary mt-6 px-6 py-3 text-sm">Connect a channel <ArrowRight width="16" height="16" /></a>
      </div>
    );
  }

  const posted = jobs.filter((j) => j.status === "published");
  const inFlight = jobs.filter((j) => !["published", "failed", "canceled"].includes(j.status));
  // Dismissed until something changes (a new post, or a status update).
  const latest = Math.max(0, ...jobs.map((j) => j.updatedAt || j.createdAt || 0));
  const showPosts = jobs.length > 0 && latest > hiddenAt;
  return (
    <div className="space-y-4 text-sm">
      {recap && <RecapHeadsUp projectId={projectId} onClose={onClose} />}
      {showPosts && (
        <div ref={postsRef} className="relative scroll-mt-4 rounded-2xl border border-line bg-cream-50 p-3">
          <button type="button" aria-label="Dismiss" title="Dismiss"
            onClick={() => { localStorage.setItem(hideKey, String(latest)); setHiddenAt(latest); }}
            className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full text-ink-400 transition hover:bg-cream-200 hover:text-ink">
            <XIcon width="14" height="14" />
          </button>
          <p className="mb-2 pr-8 font-display text-sm font-bold text-ink">
            {inFlight.length ? "Posting now…" : posted.length ? `Posted to ${posted.length} channel${posted.length === 1 ? "" : "s"}` : "This clip's posts"}
          </p>
          <ul className="space-y-2">
            {jobs.map((j) => (
              <li key={j.id} className="animate-slide-in rounded-xl border border-line bg-paper px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2"><PlatformBadge platform={j.platform} small /> <span className="truncate">{j.accountName}</span></span>
                  <span className="flex items-center gap-2">
                    <PublishStatus status={j.status} />
                    {j.result?.url && (
                      <a href={j.result.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-clay-600 hover:underline">
                        View <ExternalIcon width="13" height="13" />
                      </a>
                    )}
                  </span>
                </div>
                {j.status === "failed" && (
                  <div className="mt-2 flex items-start justify-between gap-3 border-t border-line pt-2">
                    <p className="text-xs leading-relaxed text-magenta">{plainError(j.error)}</p>
                    <button type="button" onClick={() => api.retryPublish(j.id).catch((e) => setError(e.message))}
                      className="shrink-0 rounded-full border border-line px-3 py-1 text-xs font-bold text-ink-600 transition hover:border-clay/40 hover:text-clay-600">
                      Try again
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {posted.some((j) => j.platform === "youtube") && (
            <p className="mt-2 text-xs text-ink-400">New YouTube uploads can take a few minutes to finish processing before they play.</p>
          )}
        </div>
      )}
      <div>
        <p className="label">{jobs.length ? "Post again to" : "Post to"} <span className="normal-case tracking-normal text-ink-400">tap a channel to select it</span></p>
        <div className="flex flex-wrap gap-2">
          {accounts.map((a) => (
            <button key={a.id} type="button" role="checkbox" aria-checked={!!selected[a.id]} onClick={() => setSelected((s) => ({ ...s, [a.id]: !s[a.id] }))}
              className={`chip inline-flex items-center gap-2 ${selected[a.id] ? "chip-on" : "chip-off"}`}>
              <span className={`grid h-4 w-4 place-items-center rounded border transition ${selected[a.id] ? "border-clay bg-clay text-white" : "border-ink-400/50 bg-white"}`}>
                {selected[a.id] && <CheckIcon width="11" height="11" />}
              </span>
              <PlatformBadge platform={a.platform} small /> {a.name}
              {a.status !== "ok" && <span className="text-[10px] text-clay-600" title="Reconnect this channel">!</span>}
            </button>
          ))}
        </div>
        {blocked.map(([a, rule]) => (
          <p key={a.id} className="mt-2 flex items-start gap-1.5 rounded-xl border border-honey/40 bg-honey/10 px-3 py-2 text-xs text-ink-600">
            <InfoIcon width="14" height="14" className="mt-px shrink-0 text-honey" />
            <span><b>{a.name}:</b> {rule}</span>
          </p>
        ))}
        {chosen.some((a) => a.status !== "ok") && (
          <p className="mt-2 text-xs text-magenta">A selected channel needs reconnecting. <a href="#/accounts" className="font-semibold underline">Open Channels</a></p>
        )}
      </div>
      <AiWriter projectId={projectId} clip={clip}
        platform={platforms.has("youtube") ? "youtube" : [...platforms][0] || "youtube"}
        onWritten={(r, name) => {
          setUndo({ title, description, hashtags, ytTags });
          setTitle(r.title);
          setDescription(r.caption);
          if (r.hashtags?.length) setHashtags(r.hashtags.join(" "));
          if (r.tags?.length) setYtTags(r.tags.join(", "));
          setPack(r.titles?.length || r.thumbnail?.length ? { titles: r.titles || [], thumbnail: r.thumbnail || [], lane: r.lane || "" } : null);
          setWrittenBy(name);
        }} />
      {pack && <TitlePack pack={pack} current={title} onPick={setTitle} />}
      {writtenBy && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-500">
          <CheckIcon width="13" height="13" className="text-pine" /> Written by {writtenBy}. Edit anything before you post.
          {undo && <button type="button" className="font-bold text-clay-600 hover:underline" onClick={() => { setTitle(undo.title); setDescription(undo.description); setHashtags(undo.hashtags); setYtTags(undo.ytTags); setUndo(null); setWrittenBy(null); }}>Undo</button>}
        </p>
      )}
      <div>
        <label className="label">Title / hook</label>
        <input className="input" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label className="label">Caption</label>
        <textarea className="input min-h-[70px]" maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div>
        <label className="label">Hashtags</label>
        <input className="input" value={hashtags} onChange={(e) => setHashtags(e.target.value)} placeholder="#shorts #podcast" />
      </div>
      {platforms.has("youtube") && (
        <div>
          <label className="label">YouTube tags</label>
          <input className="input" value={ytTags} onChange={(e) => setYtTags(e.target.value)} placeholder="podcast, business advice, motivation" />
          <p className="mt-1.5 text-xs text-ink-400">Comma-separated keywords that help YouTube surface your Short. Up to 20.</p>
        </div>
      )}
      {[...platforms].filter((p) => PRIVACY[p]).map((p) => (
        <div key={p}>
          <p className="label">{p === "youtube" ? "YouTube" : "TikTok"} privacy</p>
          <div className="flex flex-wrap gap-2">
            {PRIVACY[p].map((v) => (
              <button key={v} onClick={() => setPrivacy((s) => ({ ...s, [p]: v }))} className={`chip ${privacy[p] === v ? "chip-on" : "chip-off"}`}>{PRIVACY_LABELS[v]}</button>
            ))}
          </div>
        </div>
      ))}
      {platforms.has("tiktok") && (
        <div>
          <p className="label">TikTok mode</p>
          <div className="flex gap-2">
            <button onClick={() => setTiktokMode("draft")} className={`chip ${tiktokMode === "draft" ? "chip-on" : "chip-off"}`}>Send to drafts</button>
            <button onClick={() => setTiktokMode("direct")} className={`chip ${tiktokMode === "direct" ? "chip-on" : "chip-off"}`}>Post directly</button>
          </div>
          <p className="mt-1.5 text-xs text-ink-400">
            {tiktokMode === "draft"
              ? "The video lands in your TikTok inbox; open TikTok to add a sound and post. Works for every account."
              : "Until TikTok approves RinDrow, direct posts can only be private (Only me). Use Send to drafts to post publicly."}
          </p>
        </div>
      )}
      <div>
        <label className="label flex items-center gap-1"><CalendarIcon width="12" height="12" /> Schedule (optional)</label>
        <input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} min={new Date(Date.now() + 5 * 60_000).toISOString().slice(0, 16)} />
      </div>
      <CoverPicker key={clip.id} clip={clip} projectId={projectId} suggest={pack?.thumbnail} />
      {error && !similar && <p className="rounded-xl border border-magenta/30 bg-magenta-100 px-3 py-2 text-magenta">{error}</p>}
      {error && similar && (
        <div className="rounded-xl bg-honey/15 px-3.5 py-3 text-ink-600">
          <p>{error}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => submit(true)} className="btn-ghost px-3 py-1.5 text-xs">Post anyway</button>
            <button type="button" onClick={() => { setError(null); setSimilar(false); }} className="px-2 text-xs font-semibold text-ink-500 hover:text-ink">Pick another clip</button>
          </div>
        </div>
      )}
      <button onClick={() => submit()} disabled={!sendable.length || busy} className="btn-primary w-full">
        {busy ? <Spinner width="16" height="16" /> : <ShareIcon width="16" height="16" />}
        {!chosen.length ? "Select a channel above" : !sendable.length ? "This clip can't go to the selected channel" : `${when ? "Schedule" : "Publish"} to ${sendable.length === 1 ? sendable[0].name : `${sendable.length} channels`}`}
      </button>


    </div>
  );
}

function GuestPublish() {
  return (
    <div className="flex flex-col items-center px-2 py-8 text-center">
      <div className="flex -space-x-2">
        {["youtube", "tiktok", "instagram", "facebook"].map((p) => <PlatformIcon key={p} platform={p} size={40} className="ring-4 ring-paper" />)}
      </div>
      <h3 className="mt-5 font-display text-xl font-bold">Post this clip everywhere</h3>
      <p className="mt-2 max-w-xs text-sm text-ink-500">Create a free account to publish or schedule to YouTube, TikTok, Instagram and Facebook. Your clips come with you.</p>
      <button type="button" onClick={() => requireAccount("Create a free account to publish your clip").catch(() => {})} className="btn-primary mt-6 px-6 py-3 text-sm">
        Create free account <ArrowRight width="16" height="16" />
      </button>
    </div>
  );
}

export default function ClipModal({ clip, projectId, sourceTitle, recap = false, editable = true, onClose, onPrev, onNext }) {
  const tabs = editable ? TABS : TABS.filter(([k]) => k !== "edit"); // recaps and story videos: restyle the whole project instead
  const [tab, setTab] = useState("details");
  const { isGuest } = useAuth();

  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && onPrev) onPrev();
      if (e.key === "ArrowRight" && onNext) onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrev, onNext]);

  if (!clip) return null;
  const wide = clip.aspect === "16:9" || clip.aspect === "original";

  return (
    // Phones: a full-screen sheet that scrolls as one page. Larger screens: the centred two-column dialog.
    <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-sm md:grid md:place-items-center md:p-3" onClick={onClose}>
      <div
        className={`flex h-[100dvh] w-full ${wide ? "md:max-w-5xl" : "md:max-w-4xl"} animate-pop-in flex-col overflow-y-auto overscroll-contain bg-paper md:h-auto md:max-h-[94vh] md:flex-row md:overflow-hidden md:rounded-xl2 md:border md:border-line md:shadow-lift`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`relative flex shrink-0 items-center justify-center bg-black ${wide ? "md:w-3/5" : "md:w-[42%]"}`}>
          <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-30 grid h-10 w-10 place-items-center rounded-full bg-black/55 text-white backdrop-blur md:hidden">
            <XIcon width="18" height="18" />
          </button>
          <VideoPlayer
            src={withToken(clip.videoUrl)}
            poster={withToken(clip.thumbUrl) || undefined}
            protect={isGuest}
            onDownload={isGuest ? undefined : () => gatedDownload(withToken(clip.downloadUrl))}
            className="w-full"
            videoClassName="max-h-[58dvh] md:max-h-[94vh]"
          />
          {onPrev && <button onClick={onPrev} className="absolute left-2 top-1/2 z-20 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-xl font-bold text-white backdrop-blur transition hover:bg-clay" aria-label="Previous clip">‹</button>}
          {onNext && <button onClick={onNext} className="absolute right-2 top-1/2 z-20 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-xl font-bold text-white backdrop-blur transition hover:bg-clay" aria-label="Next clip">›</button>}
        </div>
        <div className="flex flex-col md:min-h-0 md:flex-1">
          <div className="flex items-start justify-between gap-3 border-b border-line px-4 pb-3 pt-4 sm:px-5 sm:pb-4 sm:pt-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {clipNumber(clip) && <span className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">Clip {clipNumber(clip)}</span>}
                <span className="rounded-full border border-line px-2.5 py-0.5 text-[11px] font-bold text-ink-600">{clip.aspect}</span>
                {clip.duration != null && <span className="rounded-full border border-line px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-ink-600">{fmtDuration(clip.duration)}</span>}
                {clip.score != null && <span className="rounded-full bg-clay-100 px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums text-clay-600">Virality {Math.round(clip.score * 100)}</span>}
              </div>
              <h2 className="mt-2 font-display text-xl font-extrabold leading-tight tracking-tight text-ink sm:text-2xl">{clipTitle(clip)}</h2>
              <p className="mt-1 hidden text-xs font-medium text-ink-400 sm:block">
                <kbd className="rounded border border-line px-1 font-mono">←</kbd> <kbd className="rounded border border-line px-1 font-mono">→</kbd> browse clips · <kbd className="rounded border border-line px-1 font-mono">Space</kbd> play · <kbd className="rounded border border-line px-1 font-mono">F</kbd> full screen
              </p>
            </div>
            <button onClick={onClose} className="hidden h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-ink-500 hover:text-ink md:grid" aria-label="Close">
              <XIcon width="18" height="18" />
            </button>
          </div>
          <div className="sticky top-0 z-20 bg-paper px-4 pb-2 pt-3 sm:px-5 sm:pt-4 md:static md:pb-0">
            <div role="tablist" className={`grid ${tabs.length === 3 ? "grid-cols-3" : "grid-cols-2"} gap-1 rounded-full bg-cream-100 p-1 ring-1 ring-line`}>
              {tabs.map(([k, label, icon]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`flex items-center justify-center gap-1.5 rounded-full px-2 py-2.5 text-sm font-extrabold sm:gap-2 sm:px-4 tracking-tight transition ${tab === k ? "bg-white text-ink shadow-[0_4px_14px_-6px_rgba(15,11,30,0.35)] ring-1 ring-line" : "text-ink-500 hover:text-ink"}`}>
                  <span className={tab === k ? "text-clay" : ""}>{icon}</span>{label}
                </button>
              ))}
            </div>
          </div>
          <div className="p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5 md:min-h-0 md:flex-1 md:overflow-auto">
            {tab === "details" ? <Details clip={clip} projectId={projectId} /> : tab === "edit" ? <ClipEditor key={clip.id} projectId={projectId} clip={clip} onSaved={onClose} /> : isGuest ? <GuestPublish /> : <PublishPanel key={clip.id} clip={clip} projectId={projectId} sourceTitle={sourceTitle} recap={recap} onClose={onClose} />}
          </div>
        </div>
      </div>
    </div>
  );
}
