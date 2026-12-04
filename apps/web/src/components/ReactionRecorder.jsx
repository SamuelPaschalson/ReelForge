import { useEffect, useRef, useState } from "react";
import { XIcon, Spinner } from "./Icons.jsx";

// Record a reaction while the finished clip plays, perfectly in step:
// camera preview -> "start when you're ready" -> 3-2-1 -> the clip plays from
// the start as recording begins. Pause stops both (so they never drift),
// Resume continues both. At the end: watch it back, retake, or use it (it's
// uploaded through the same route as an uploaded reaction).

const TYPES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
const pickType = () => TYPES.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function ReactionRecorder({ clipUrl, projectId, clipId, onAttached, onClose }) {
  const cam = useRef(null);
  const clipVid = useRef(null);
  const review = useRef(null);
  const stream = useRef(null);
  const rec = useRef(null);
  const chunks = useRef([]);
  const [phase, setPhase] = useState("starting"); // starting | ready | countdown | recording | paused | review | uploading
  const [count, setCount] = useState(3);
  const [t, setT] = useState(0);
  const [blob, setBlob] = useState(null);
  const [error, setError] = useState(null);
  const root = useRef(null);

  // Only the recorder's videos may play: pause the clip viewer behind it (and
  // anything else) so its sound isn't heard twice or picked up by the mic.
  useEffect(() => {
    const mine = (v) => root.current && root.current.contains(v);
    document.querySelectorAll("video").forEach((v) => { if (!mine(v)) v.pause(); });
    const onPlay = (e) => { if (e.target instanceof HTMLVideoElement && !mine(e.target)) e.target.pause(); };
    document.addEventListener("play", onPlay, true);
    return () => document.removeEventListener("play", onPlay, true);
  }, []);

  // Camera + microphone.
  useEffect(() => {
    let live = true;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        setError("Recording isn't supported in this browser. Try Chrome, Edge, Firefox or Safari, or upload a video instead.");
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        if (!live) { s.getTracks().forEach((tr) => tr.stop()); return; }
        stream.current = s;
        if (cam.current) cam.current.srcObject = s;
        setPhase("ready");
      } catch (e) {
        setError(e?.name === "NotAllowedError"
          ? "Camera access was blocked. Allow the camera and microphone for this site in your browser, then try again."
          : "We couldn't open your camera. Check that no other app is using it, then try again.");
      }
    })();
    return () => {
      live = false;
      try { rec.current?.state !== "inactive" && rec.current?.stop(); } catch { /* ignore */ }
      stream.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  // Keep the timer in step with the clip.
  useEffect(() => {
    const v = clipVid.current;
    if (!v) return undefined;
    const tick = () => setT(v.currentTime || 0);
    v.addEventListener("timeupdate", tick);
    return () => v.removeEventListener("timeupdate", tick);
  }, []);

  function finish() {
    clipVid.current?.pause();
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
  }

  async function begin() {
    setError(null);
    setPhase("countdown");
    for (let n = 3; n > 0; n -= 1) {
      setCount(n);
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 1000));
    }
    const v = clipVid.current;
    chunks.current = [];
    const type = pickType();
    const r = new MediaRecorder(stream.current, type ? { mimeType: type, videoBitsPerSecond: 4_000_000 } : undefined);
    r.ondataavailable = (e) => { if (e.data?.size) chunks.current.push(e.data); };
    r.onstop = () => {
      const b = new Blob(chunks.current, { type: r.mimeType || "video/webm" });
      setBlob(b);
      setPhase("review");
    };
    rec.current = r;
    v.currentTime = 0;
    v.onended = finish;
    try {
      await v.play();          // the clip starts...
    } catch {
      setError("The clip couldn't play. Press Start again.");
      setPhase("ready");
      return;
    }
    r.start(250);              // ...and recording starts with it
    setPhase("recording");
  }

  function pause() {
    clipVid.current?.pause();
    if (rec.current?.state === "recording") rec.current.pause();
    setPhase("paused");
  }

  async function resume() {
    if (rec.current?.state === "paused") rec.current.resume();
    try { await clipVid.current?.play(); } catch { /* ignore */ }
    setPhase("recording");
  }

  function retake() {
    setBlob(null);
    setT(0);
    if (clipVid.current) clipVid.current.currentTime = 0;
    setPhase("ready");
  }

  async function use() {
    if (!blob) return;
    setPhase("uploading");
    setError(null);
    try {
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      const fd = new FormData();
      fd.append("file", new File([blob], `reaction.${ext}`, { type: blob.type }));
      const r = await fetch(`/api/projects/${projectId}/clips/${clipId}/reaction`, { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Upload failed.");
      onAttached(j.reaction);
      onClose();
    } catch (e) {
      setError(e.message);
      setPhase("review");
    }
  }

  const reviewUrl = blob ? URL.createObjectURL(blob) : null;
  useEffect(() => () => reviewUrl && URL.revokeObjectURL(reviewUrl), [reviewUrl]);
  const live = phase === "recording" || phase === "paused";

  return (
    <div ref={root} className="fixed inset-0 z-[100] flex items-center justify-center bg-night/85 p-0 backdrop-blur-sm sm:p-4" role="dialog" aria-modal="true" aria-label="Record your reaction">
      <div className="flex h-[100dvh] w-full max-w-4xl flex-col overflow-y-auto bg-paper sm:h-auto sm:max-h-[94vh] sm:rounded-[1.5rem]">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            {live && <span className={`h-2.5 w-2.5 rounded-full ${phase === "recording" ? "animate-pulse bg-magenta" : "bg-honey"}`} />}
            <p className="font-display text-lg font-bold">{phase === "review" || phase === "uploading" ? "Your reaction" : live ? (phase === "recording" ? "Recording" : "Paused") : "Record your reaction"}</p>
            {live && <span className="text-sm tabular-nums text-ink-500">{mmss(t)}</span>}
          </div>
          <button type="button" onClick={onClose} disabled={phase === "uploading"} aria-label="Close" className="grid h-9 w-9 cursor-pointer place-items-center rounded-full text-ink-500 hover:bg-cream-100 hover:text-ink"><XIcon width="16" height="16" /></button>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
          {/* the clip, with sound */}
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={clipVid} src={clipUrl} playsInline preload="auto" className="aspect-[9/16] max-h-[60dvh] w-full object-contain" />
            <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">Clip</span>
          </div>
          {/* you */}
          <div className="relative overflow-hidden rounded-2xl bg-night">
            {phase === "review" || phase === "uploading"
              ? <video ref={review} src={reviewUrl} controls playsInline className="aspect-[9/16] max-h-[60dvh] w-full object-contain" />
              : <video ref={cam} autoPlay muted playsInline className="aspect-[9/16] max-h-[60dvh] w-full -scale-x-100 object-cover" />}
            <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">You</span>
            {phase === "countdown" && (
              <div className="absolute inset-0 grid place-items-center bg-black/40">
                <span key={count} className="animate-pop-in font-display text-7xl font-extrabold text-white">{count}</span>
              </div>
            )}
            {phase === "starting" && !error && <div className="absolute inset-0 grid place-items-center text-white/80"><Spinner width="26" height="26" /></div>}
          </div>
        </div>

        <div className="border-t border-line px-5 py-4">
          {error && <p className="mb-3 rounded-xl bg-magenta-100/60 px-3 py-2 text-sm text-magenta">{error}</p>}
          {phase === "ready" && (
            <p className="mb-3 text-sm text-ink-600"><b className="text-ink">Start when you're ready.</b> After a 3-second countdown the clip plays from the beginning and recording starts with it. Wear headphones so the clip's sound isn't recorded twice.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {phase === "ready" && <button type="button" onClick={begin} className="btn-primary cursor-pointer px-6 py-3">Start recording</button>}
            {phase === "recording" && <button type="button" onClick={pause} className="btn-ghost cursor-pointer px-5 py-2.5">Pause</button>}
            {phase === "paused" && <button type="button" onClick={resume} className="btn-primary cursor-pointer px-5 py-2.5">Resume</button>}
            {live && <button type="button" onClick={finish} className="rounded-full bg-magenta px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#e8206a]">Stop</button>}
            {(phase === "review" || phase === "uploading") && (
              <>
                <button type="button" onClick={use} disabled={phase === "uploading"} className="btn-primary cursor-pointer px-6 py-3">
                  {phase === "uploading" ? <><Spinner width="16" height="16" /> Attaching…</> : "Use this reaction"}
                </button>
                <button type="button" onClick={retake} disabled={phase === "uploading"} className="btn-ghost cursor-pointer px-5 py-2.5">Retake</button>
              </>
            )}
            {live && <span className="text-xs text-ink-400">Pause stops the clip and the recording together, so they stay in sync.</span>}
            {phase === "review" && <span className="text-xs text-ink-400">Then press Save and re-render to build the clip with your reaction.</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
