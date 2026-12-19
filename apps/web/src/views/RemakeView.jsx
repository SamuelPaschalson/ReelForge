import { useEffect, useState } from "react";
import { api } from "../api.js";
import { navigate } from "../router.js";
import { normalizeLink } from "../linkUrl.js";
import StyleBreakdown from "../components/StyleBreakdown.jsx";
import ConfirmAction from "../components/ConfirmAction.jsx";
import { STYLE_LOOKS } from "../components/CaptionPreview.jsx";
import { ArrowRight, FilmIcon, Spinner, TrashIcon } from "../components/Icons.jsx";

// Remake a style: a Short you like, shot by shot, and an original shot list for your own
// topic in the same rhythm. Only structure and style carry over, never words or footage.
const STEPS = ["Getting the video", "Finding the shots", "Listening to what is said", "Looking at every shot", "Writing your shot list"];
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function useLookInNewProject(r, reference = null) {
  return () => {
    sessionStorage.setItem("rf_style_preset", JSON.stringify({
      captionStyle: r.captionStyle, burnCaptions: r.burnCaptions, captionY: r.captionY ?? null, captionAnimation: r.captionAnimation ?? null,
      hookTitle: r.hookTitle, progressBar: r.progressBar, aspect: r.aspect, reframe: r.reframe, intensity: r.intensity, broll: r.broll,
      summary: r.summary || "", reference,
    }));
    navigate("/new?tool=look");
  };
}

function Look({ r, reference }) {
  const use = useLookInNewProject(r, reference);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-clay-100/50 px-4 py-3 text-sm text-ink-600">
      <span className="min-w-0 flex-1">
        <b className="text-ink">The look:</b> {r.summary} {STYLE_LOOKS[r.captionStyle]?.label || r.captionStyle} captions, {r.aspect}, {r.cutsPerMin ? `${r.cutsPerMin} cuts a minute` : "no cuts"}
        {r.progressBar ? ", progress bar" : ""}{r.hookTitle ? ", title card" : ""}.
      </span>
      <button type="button" onClick={use} className="btn-primary px-4 py-2 text-sm">Make a project with this look <ArrowRight width="15" height="15" /></button>
    </div>
  );
}

export default function RemakeView() {
  const [url, setUrl] = useState("");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [fresh, setFresh] = useState(null);

  useEffect(() => { api.remakes().then(setSaved).catch(() => setSaved([])); }, []);
  useEffect(() => {
    if (!busy) return undefined;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(STEPS.length - 1, s + 1)), 18_000);
    return () => clearInterval(t);
  }, [busy]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.styleClone(normalizeLink(url), { breakdown: true, topic: topic.trim() });
      setFresh({ id: r.saved || "new", url: normalizeLink(url), topic: topic.trim(), createdAt: Date.now(), result: r });
      setOpenId(null);
      api.remakes().then(setSaved).catch(() => {});
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id) => {
    await api.deleteRemake(id).catch(() => {});
    setSaved((l) => (l || []).filter((x) => x.id !== id));
    if (openId === id) setOpenId(null);
    if (fresh?.id === id) setFresh(null);
  };
  const shown = openId ? (saved || []).find((x) => x.id === openId) : fresh;

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 max-w-3xl">
        <h1 className="page-title">Remake a style</h1>
        <p className="mt-2 text-ink-500">
          Found a Short that works? Paste it here. RinDrow takes it apart shot by shot (what each shot does and why it keeps
          people watching), then writes an original shot list for your own topic in the same rhythm: what to film, what to say
          and what to put on screen. Only the structure and style carry over, never the words or footage.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <div className="space-y-6 xl:sticky xl:top-4 xl:self-start">
          <div className="card grid gap-3 p-5">
            <label className="text-xs font-bold uppercase tracking-wide text-ink-400" htmlFor="rm-url">A Short, Reel or TikTok you like</label>
            <input id="rm-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." />
            <label className="mt-1 text-xs font-bold uppercase tracking-wide text-ink-400" htmlFor="rm-topic">Your video's topic</label>
            <textarea id="rm-topic" className="input min-h-[72px] resize-y" maxLength={200} value={topic} onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. how I make sourdough at home, or our new running shoe" />
            <p className="text-xs text-ink-400">Leave it empty to get only the breakdown. Videos up to 3 minutes. Uses one request to your connected AI (Claude or Gemini).</p>
            <button type="button" className="btn-primary mt-1 w-full" disabled={busy || !normalizeLink(url)} onClick={run}>
              {busy ? <><Spinner width="17" height="17" /> {STEPS[step]}...</> : topic.trim() ? "Break it down and write my shot list" : "Break it down"}
            </button>
            {busy && <p className="text-center text-xs text-ink-400">This takes a minute or two. You can stay on this page.</p>}
            {error && <p className="rounded-xl bg-magenta-100 px-3 py-2 text-sm text-magenta">{error}</p>}
          </div>

          <div className="card p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Your breakdowns</p>
            {saved == null ? <p className="mt-3 text-sm text-ink-400"><Spinner width="14" height="14" /> Loading...</p>
              : saved.length === 0 ? <p className="mt-2 text-sm text-ink-400">Breakdowns you make are kept here, so your shot list is ready while you film.</p>
                : (
                  <ul className="mt-2 divide-y divide-line">
                    {saved.map((x) => (
                      <li key={x.id} className="flex items-center gap-2 py-2">
                        <button type="button" onClick={() => { setOpenId(x.id); setFresh(null); }}
                          className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition ${shown?.id === x.id ? "bg-clay-100/60" : "hover:bg-cream-50"}`}>
                          <span className="block truncate text-sm font-semibold text-ink">{x.topic || "Breakdown only"}</span>
                          <span className="block truncate text-xs text-ink-400">{day(x.createdAt)} · {x.result?.breakdown?.shots?.length || 0} shots · {x.url.replace(/^https?:\/\/(www\.)?/, "")}</span>
                        </button>
                        <ConfirmAction title="Delete this breakdown?" body="The shot list goes too." confirmLabel="Delete" onConfirm={() => remove(x.id)}
                          ariaLabel="Delete breakdown" buttonClass="grid h-8 w-8 place-items-center rounded-full text-ink-400 hover:bg-magenta-100 hover:text-magenta">
                          <TrashIcon width="15" height="15" />
                        </ConfirmAction>
                      </li>
                    ))}
                  </ul>
                )}
          </div>
        </div>

        <div className="min-w-0">
          {shown ? (
            <div className="card grid gap-4 p-5 sm:p-6">
              <div>
                <p className="font-display text-lg font-bold text-ink">{shown.topic ? `Your video: ${shown.topic}` : "Breakdown"}</p>
                <a href={shown.url} target="_blank" rel="noreferrer" className="text-xs text-ink-400 hover:text-clay-600 hover:underline">Reference: {shown.url}</a>
              </div>
              <Look r={shown.result} reference={shown.url} />
              <StyleBreakdown breakdown={shown.result.breakdown} shotList={shown.result.shotList} />
            </div>
          ) : (
            <div className="card flex min-h-[320px] flex-col items-center justify-center p-10 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-cream-100 text-ink-400"><FilmIcon width="26" height="26" /></span>
              <h2 className="mt-4 text-lg font-bold">Your shot list appears here</h2>
              <p className="mt-2 max-w-md text-sm text-ink-500">
                You'll see every shot of the reference with its job (hook, setup, payoff...), the camera, the text on screen and why it
                works, then your own version to film. Copy it to your phone, or make a project with the same look.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
