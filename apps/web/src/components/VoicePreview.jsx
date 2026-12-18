import { useEffect, useState } from "react";
import { PlayIcon, Spinner, StopIcon } from "./Icons.jsx";

// "Play sample" next to a narrator picker. Free narrators are spoken once by the server's
// local voice model and cached; ElevenLabs voices use their own preview link.
let current = null; // one sample at a time across the page

// Also used for background music: pass src (and what="track").
export default function VoicePreview({ voice, voices = [], src: given = null, what = "voice" }) {
  const [state, setState] = useState("idle"); // idle | loading | playing | error
  const el = voices.find((v) => v.id === voice);
  const src = given || (voice?.startsWith("el:") ? el?.preview || null : voice ? `/api/voices/${encodeURIComponent(voice)}/sample` : null);

  useEffect(() => () => { if (current?.owner === setState) { current.audio.pause(); current = null; } }, []);
  useEffect(() => {
    if (current?.owner === setState) { current.audio.pause(); current = null; }
    setState("idle");
  }, [voice, src]);

  if (!src) return null;
  const toggle = () => {
    if (current?.owner === setState) { current.audio.pause(); current = null; setState("idle"); return; }
    if (current) { current.audio.pause(); current.owner("idle"); current = null; }
    const audio = new Audio(src);
    current = { audio, owner: setState };
    setState("loading");
    audio.onplaying = () => setState("playing");
    audio.onended = () => { if (current?.audio === audio) current = null; setState("idle"); };
    audio.onerror = () => { if (current?.audio === audio) current = null; setState("error"); };
    audio.play().catch(() => { if (current?.audio === audio) current = null; setState("error"); });
  };
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={toggle} className="btn-ghost px-3 py-2 text-sm" aria-label={state === "playing" ? "Stop sample" : `Play a sample of this ${what}`}>
        {state === "loading" ? <Spinner width="14" height="14" /> : state === "playing" ? <StopIcon width="14" height="14" /> : <PlayIcon width="14" height="14" />}
        {state === "playing" ? "Stop" : "Play sample"}
      </button>
      {state === "loading" && <span className="text-xs text-ink-400">Preparing the sample, the first play takes a few seconds</span>}
      {state === "error" && <span className="text-xs text-magenta">Couldn't play this {what}. Try again.</span>}
    </span>
  );
}
