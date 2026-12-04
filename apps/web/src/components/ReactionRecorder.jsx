import { useEffect, useMemo, useRef, useState } from "react";
import { XIcon, Spinner } from "./Icons.jsx";

// Record a reaction while the finished clip plays, perfectly in step:
// camera preview -> "start when you're ready" -> 3-2-1 -> the clip plays from
// the start as recording begins. Pause stops both (so they never drift),
// Resume continues both. At the end: watch it back, retake, or use it (it's
// uploaded through the same route as an uploaded reaction).

const TYPES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
const pickType = () => TYPES.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
// Reaction buttons: tap while recording; each becomes a pop-in stamp (and a sound) at that moment.
const REACTIONS = [
  ["lol", "\u{1F602}", "LOL", "bg-[#FFD700] text-ink"],
  ["fire", "\u{1F525}", "Fire", "bg-[#FF4F00] text-white"],
  ["wow", "\u{1F62E}", "Wow", "bg-[#3D8AFF] text-white"],
  ["dead", "\u{1F480}", "Dead", "bg-[#7A44E0] text-white"],
  ["facts", "\u{1F44F}", "Facts", "bg-[#3AB857] text-white"],
  ["cap", "\u{1F9E2}", "Cap", "bg-[#E84040] text-white"],
  ["love", "\u2764\uFE0F", "Love", "bg-[#FF40A0] text-white"],
];
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// Reaction time -> clip time. During a talking pause the clip is frozen at h.at.
function clipTimeAt(rt, holds) {
  let shift = 0;
  for (const h of [...holds].sort((a, b) => a.at - b.at)) {
    const start = h.at + shift;
    if (rt < start) break;
    if (rt < start + h.dur) return { t: h.at, frozen: true };
    shift += h.dur;
  }
  return { t: rt - shift, frozen: false };
}
const STAMP_LOOK = {
  lol: ["LOL", "#FFD700", "#141414"], fire: ["FIRE", "#FF4F00", "#fff"], wow: ["WOW", "#3D8AFF", "#fff"],
  dead: ["DEAD", "#7A44E0", "#fff"], facts: ["FACTS", "#3AB857", "#fff"], cap: ["CAP", "#E84040", "#fff"], love: ["LOVE", "#FF40A0", "#fff"],
};
const STAMP_SPOTS = [[30, 22, -7], [70, 26, 6], [50, 18, -4], [32, 34, 5], [68, 16, -6]];

// What the finished clip will look like: the clip with your reaction placed on it, played in sync.
function ReactionPreview({ clipUrl, rxUrl, rxRef, duration, holds, stamps, pos, voice }) {
  const clip = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [rt, setRt] = useState(0);
  const [frozen, setFrozen] = useState(false);
  const [ct, setCt] = useState(0);

  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    const step = () => {
      const r = rxRef.current, c = clip.current;
      if (r && c) {
        const now = r.currentTime || 0;
        const m = clipTimeAt(now, holds);
        if (m.frozen) {
          if (!c.paused) c.pause();
          if (Math.abs(c.currentTime - m.t) > 0.05) c.currentTime = m.t;
        } else {
          if (Math.abs(c.currentTime - m.t) > 0.25) c.currentTime = m.t;
          if (c.paused && !c.ended) c.play().catch(() => {});
        }
        setRt(now); setFrozen(m.frozen); setCt(m.t);
        if (r.ended || now >= duration) { setPlaying(false); c.pause(); }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, holds, duration, rxRef]);

  async function toggle() {
    const r = rxRef.current, c = clip.current;
    if (!r || !c) return;
    if (playing) { r.pause(); c.pause(); setPlaying(false); return; }
    if (r.ended || r.currentTime >= duration - 0.05) r.currentTime = 0;
    try { await r.play(); setPlaying(true); } catch { /* ignore */ }
  }

  function seek(v) {
    const r = rxRef.current, c = clip.current;
    if (!r || !c) return;
    r.currentTime = v;
    const m = clipTimeAt(v, holds);
    c.currentTime = m.t;
    setRt(v); setFrozen(m.frozen); setCt(m.t);
  }

  // One fixed set of elements: changing "Place it" only moves them, so the videos never reload.
  const stack = pos === "top" || pos === "bottom";
  const clipBox = stack
    ? { left: 0, width: "100%", height: "50%", top: pos === "top" ? "50%" : 0 }
    : { left: 0, width: "100%", height: "100%", top: 0 };
  const rxBox = stack
    ? { left: 0, width: "100%", height: "50%", top: pos === "top" ? 0 : "50%" }
    : { width: "36%", ...{
      tl: { left: "4%", top: "6%" }, tr: { right: "4%", top: "6%" },
      bl: { left: "4%", bottom: "16%" }, br: { right: "4%", bottom: "16%" },
    }[pos] };
  const active = stamps
    .map((x, i) => ({ ...x, i }))
    .filter((x) => !frozen && ct >= x.t && ct < x.t + 1.4);

  return (
    <div className="mx-auto w-full max-w-[340px]">
      <div className="relative aspect-[9/16] w-full cursor-pointer overflow-hidden rounded-2xl bg-black" onClick={toggle}>
        <div className="absolute overflow-hidden" style={clipBox}>
          <video ref={clip} src={clipUrl} playsInline preload="auto" className={`h-full w-full ${stack ? "object-cover" : "object-contain"}`} />
        </div>
        <div className={`absolute overflow-hidden bg-black ${stack ? "" : "border-[3px] border-white shadow-lg"}`} style={rxBox}>
          <video ref={rxRef} src={rxUrl} playsInline muted={voice === "mute"} preload="auto"
            className={stack ? "h-full w-full object-cover" : "block w-full"} />
        </div>
        {active.map((x) => {
          const [label, bg, fg] = STAMP_LOOK[x.kind] || STAMP_LOOK.lol;
          const [l, tp, rot] = STAMP_SPOTS[x.i % STAMP_SPOTS.length];
          return (
            <span key={x.i} className="pointer-events-none absolute" style={{ left: `${l}%`, top: `${tp}%`, transform: `translate(-50%,-50%) rotate(${rot}deg)` }}>
              <span className="animate-pop-in block rounded-md px-2 py-0.5 font-display text-xl font-extrabold" style={{ background: bg, color: fg }}>{label}</span>
            </span>
          );
        })}
        {frozen && <span className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-bold text-white">Clip paused while you talk</span>}
        {!playing && (
          <div className="absolute inset-0 grid place-items-center bg-black/25">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-white/90 text-ink shadow-lg">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            </span>
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">Preview</span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={toggle} className="btn-ghost cursor-pointer px-3 py-1.5 text-xs">{playing ? "Pause" : "Play"}</button>
        <input type="range" min="0" max={Math.max(0.1, duration)} step="0.05" value={Math.min(rt, duration)}
          onChange={(e) => seek(Number(e.target.value))} className="flex-1 accent-[var(--color-primary,#5b3df5)]" aria-label="Preview position" />
        <span className="w-10 text-right text-xs tabular-nums text-ink-500">{mmss(rt)}</span>
      </div>
    </div>
  );
}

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
  // Talking pauses: the clip waits while recording continues ({at: clip s, dur: s}).
  const holds = useRef([]);
  const holdStart = useRef(null);
  const stamps = useRef([]);
  const [bursts, setBursts] = useState([]);
  const [stampCount, setStampCount] = useState(0);
  const [pos, setPos] = useState("tr");
  const [voice, setVoice] = useState("mix");
  const [recDur, setRecDur] = useState(0);
  // Recording clock that ignores "Pause all" time (matches the recorded file).
  const clock = useRef({ start: 0, pausedAt: 0, paused: 0 });
  const elapsed = () => {
    const c = clock.current;
    return (performance.now() - c.start - c.paused - (c.pausedAt ? performance.now() - c.pausedAt : 0)) / 1000;
  };

  // Only the recorder's videos may play: pause the clip viewer behind it (and
  // anything else) so its sound isn't heard twice or picked up by the mic.
  useEffect(() => {
    const mine = (v) => root.current && root.current.contains(v);
    document.querySelectorAll("video").forEach((v) => { if (!mine(v)) v.pause(); });
    const onPlay = (e) => { if (e.target instanceof HTMLVideoElement && !mine(e.target)) e.target.pause(); };
    document.addEventListener("play", onPlay, true);
    return () => document.removeEventListener("play", onPlay, true);
  }, []);

  // Camera + microphone: on while recording only. Turned off as soon as recording stops.
  const alive = useRef(true);
  function stopCamera() {
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
    if (cam.current) cam.current.srcObject = null;
  }
  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Recording isn't supported in this browser. Try Chrome, Edge, Firefox or Safari, or upload a video instead.");
      return;
    }
    setPhase("starting");
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (!alive.current) { s.getTracks().forEach((tr) => tr.stop()); return; }
      stream.current = s;
      if (cam.current) cam.current.srcObject = s;
      setPhase("ready");
    } catch (e) {
      setError(e?.name === "NotAllowedError"
        ? "Camera access was blocked. Allow the camera and microphone for this site in your browser, then try again."
        : "We couldn't open your camera. Check that no other app is using it, then try again.");
    }
  }
  useEffect(() => {
    alive.current = true;
    openCamera();
    return () => {
      alive.current = false;
      try { rec.current?.state !== "inactive" && rec.current?.stop(); } catch { /* ignore */ }
      stopCamera();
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

  function closeHold() {
    if (holdStart.current) {
      const dur = elapsed() - holdStart.current.t;
      if (dur >= 0.3) holds.current.push({ at: Math.round(holdStart.current.at * 1000) / 1000, dur: Math.round(dur * 1000) / 1000 });
      holdStart.current = null;
    }
  }

  function finish() {
    closeHold();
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
    holds.current = [];
    stamps.current = [];
    setStampCount(0);
    const type = pickType();
    const r = new MediaRecorder(stream.current, type ? { mimeType: type, videoBitsPerSecond: 4_000_000 } : undefined);
    r.ondataavailable = (e) => { if (e.data?.size) chunks.current.push(e.data); };
    r.onstop = () => {
      setRecDur(Math.max(0.1, elapsed()));
      stopCamera(); // done recording: camera and mic off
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
    clock.current = { start: performance.now(), pausedAt: 0, paused: 0 };
    setPhase("recording");
  }

  // Pause all: the clip and the recording stop together.
  function pause() {
    closeHold();
    clipVid.current?.pause();
    if (rec.current?.state === "recording") rec.current.pause();
    clock.current.pausedAt = performance.now();
    setPhase("paused");
  }

  async function resume() {
    if (rec.current?.state === "paused") rec.current.resume();
    if (clock.current.pausedAt) { clock.current.paused += performance.now() - clock.current.pausedAt; clock.current.pausedAt = 0; }
    try { await clipVid.current?.play(); } catch { /* ignore */ }
    setPhase("recording");
  }

  // Pause the clip, keep talking: the clip will freeze here in the final video.
  function talk() {
    clipVid.current?.pause();
    holdStart.current = { at: clipVid.current?.currentTime || 0, t: elapsed() };
    setPhase("talking");
  }

  async function continueClip() {
    closeHold();
    try { await clipVid.current?.play(); } catch { /* ignore */ }
    setPhase("recording");
  }

  function react(kind, emoji) {
    const t = clipVid.current?.currentTime || 0;
    stamps.current.push({ t: Math.round(t * 1000) / 1000, kind });
    setStampCount(stamps.current.length);
    const id = `${Date.now()}-${Math.random()}`;
    setBursts((b) => [...b, { id, emoji, x: 15 + Math.random() * 70 }]);
    setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 1200);
  }

  function retake() {
    setBlob(null);
    setT(0);
    if (clipVid.current) clipVid.current.currentTime = 0;
    openCamera(); // back on only for the new take
  }

  async function use() {
    if (!blob) return;
    setPhase("uploading");
    setError(null);
    try {
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      const fd = new FormData();
      fd.append("file", new File([blob], `reaction.${ext}`, { type: blob.type }));
      fd.append("holds", JSON.stringify(holds.current));
      fd.append("stamps", JSON.stringify(stamps.current));
      fd.append("pos", pos);
      fd.append("audio", voice);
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

  const reviewUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => () => reviewUrl && URL.revokeObjectURL(reviewUrl), [reviewUrl]);
  const live = phase === "recording" || phase === "paused" || phase === "talking";

  return (
    <div ref={root} className="fixed inset-0 z-[100] flex items-center justify-center bg-night/85 p-0 backdrop-blur-sm sm:p-4" role="dialog" aria-modal="true" aria-label="Record your reaction">
      <div className="flex h-[100dvh] w-full max-w-4xl flex-col overflow-y-auto bg-paper sm:h-auto sm:max-h-[94vh] sm:rounded-[1.5rem]">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            {live && <span className={`h-2.5 w-2.5 rounded-full ${phase === "recording" || phase === "talking" ? "animate-pulse bg-magenta" : "bg-honey"}`} />}
            <p className="font-display text-lg font-bold">{phase === "review" || phase === "uploading" ? "Your reaction" : live ? (phase === "recording" ? "Recording" : phase === "talking" ? "Clip paused, you're live" : "Paused") : "Record your reaction"}</p>
            {live && <span className="text-sm tabular-nums text-ink-500">{mmss(t)}</span>}
          </div>
          <button type="button" onClick={onClose} disabled={phase === "uploading"} aria-label="Close" className="grid h-9 w-9 cursor-pointer place-items-center rounded-full text-ink-500 hover:bg-cream-100 hover:text-ink"><XIcon width="16" height="16" /></button>
        </div>

        {(phase === "review" || phase === "uploading") && blob && (
          <div className="p-4 sm:p-5">
            <ReactionPreview clipUrl={clipUrl} rxUrl={reviewUrl} rxRef={review} duration={recDur}
              holds={holds.current} stamps={stamps.current} pos={pos} voice={voice} />
            <p className="mt-2 text-center text-xs text-ink-400">This is how your clip will look. Change "Place it" below and watch it move. Your camera and mic are off.</p>
          </div>
        )}
        <div className={`grid gap-3 p-4 sm:grid-cols-2 sm:p-5 ${phase === "review" || phase === "uploading" ? "hidden" : ""}`}>
          {/* the clip, with sound */}
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={clipVid} src={clipUrl} playsInline preload="auto" className="aspect-[9/16] max-h-[60dvh] w-full object-contain" />
            <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">Clip</span>
            {phase === "talking" && (
              <div className="absolute inset-x-3 bottom-3 rounded-xl bg-black/70 px-3 py-2 text-center text-xs font-semibold text-white backdrop-blur">
                Clip frozen here. Keep talking; it waits for you.
              </div>
            )}
            {/* tapped reactions float up */}
            {bursts.map((b) => (
              <span key={b.id} className="rx-float pointer-events-none absolute bottom-10 text-4xl" style={{ left: `${b.x}%` }}>{b.emoji}</span>
            ))}
          </div>
          {/* you */}
          <div className="relative overflow-hidden rounded-2xl bg-night">
            <video ref={cam} autoPlay muted playsInline className="aspect-[9/16] max-h-[60dvh] w-full -scale-x-100 object-cover" />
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
          {(phase === "review" || phase === "uploading") && (
            <div className="mb-4 grid gap-3">
              <p className="rounded-xl bg-honey/10 px-3 py-2 text-sm text-ink-600">
                <b className="text-ink">We don't keep your recording.</b> It's used to make this clip, then deleted from our servers. Download it now if you want a copy.
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-bold text-ink-500">Place it</span>
                {[["tl", "Top left"], ["tr", "Top right"], ["bl", "Bottom left"], ["br", "Bottom right"], ["top", "Above"], ["bottom", "Below"]].map(([v, l]) => (
                  <button key={v} type="button" onClick={() => setPos(v)} className={`chip cursor-pointer px-3 py-1 text-xs ${pos === v ? "chip-on" : "chip-off"}`}>{l}</button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-bold text-ink-500">Your voice</span>
                {[["mix", "Mixed in"], ["mute", "Muted"]].map(([v, l]) => (
                  <button key={v} type="button" onClick={() => setVoice(v)} className={`chip cursor-pointer px-3 py-1 text-xs ${voice === v ? "chip-on" : "chip-off"}`}>{l}</button>
                ))}
                {holds.current.length > 0 && <span className="ml-2 text-xs text-ink-400">{holds.current.length} talking pause{holds.current.length === 1 ? "" : "s"} (the clip gets longer)</span>}
                {stampCount > 0 && <span className="ml-2 text-xs text-ink-400">{stampCount} reaction{stampCount === 1 ? "" : "s"}</span>}
              </div>
            </div>
          )}
          {(phase === "recording" || phase === "talking") && (
            <div className="mb-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-bold text-ink-500">React</span>
                {REACTIONS.map(([kind, emoji, label, tone]) => (
                  <button key={kind} type="button" onClick={() => react(kind, emoji)} title={`${label}: pops on the clip right here`}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1.5 text-xs font-extrabold shadow-sm transition-transform hover:-translate-y-0.5 active:scale-90 ${tone}`}>
                    <span className="text-base leading-none">{emoji}</span>{label}
                  </button>
                ))}
                {stampCount > 0 && <span className="ml-1 text-xs text-ink-400">{stampCount} added</span>}
              </div>
            </div>
          )}
          {phase === "ready" && (
            <p className="mb-3 text-sm text-ink-600"><b className="text-ink">Start when you're ready.</b> After a 3-second countdown the clip plays from the beginning and recording starts with it. While recording, tap reactions to pop them onto the clip, or pause the clip and keep talking. Wear headphones so the clip's sound isn't recorded twice.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {phase === "ready" && <button type="button" onClick={begin} className="btn-primary cursor-pointer px-6 py-3">Start recording</button>}
            {phase === "recording" && <button type="button" onClick={talk} className="btn-primary cursor-pointer px-5 py-2.5">Pause clip, keep talking</button>}
            {phase === "talking" && <button type="button" onClick={continueClip} className="btn-primary cursor-pointer px-5 py-2.5">Continue clip</button>}
            {(phase === "recording" || phase === "talking") && <button type="button" onClick={pause} className="btn-ghost cursor-pointer px-5 py-2.5">Pause all</button>}
            {phase === "paused" && <button type="button" onClick={resume} className="btn-primary cursor-pointer px-5 py-2.5">Resume</button>}
            {live && <button type="button" onClick={finish} className="rounded-full bg-magenta px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#e8206a]">Stop</button>}
            {(phase === "review" || phase === "uploading") && (
              <>
                <button type="button" onClick={use} disabled={phase === "uploading"} className="btn-primary cursor-pointer px-6 py-3">
                  {phase === "uploading" ? <><Spinner width="16" height="16" /> Attaching…</> : "Use this reaction"}
                </button>
                <a href={reviewUrl || undefined} download={`RinDrow reaction.${blob?.type?.includes("mp4") ? "mp4" : "webm"}`} className="btn-ghost cursor-pointer px-5 py-2.5">Download my recording</a>
                <button type="button" onClick={retake} disabled={phase === "uploading"} className="btn-ghost cursor-pointer px-5 py-2.5">Retake</button>
              </>
            )}
            {live && <span className="text-xs text-ink-400">"Pause clip, keep talking" freezes the clip while you keep recording (the video gets longer). "Pause all" stops both.</span>}
            {phase === "review" && <span className="text-xs text-ink-400">Then press Save and re-render to build the clip with your reaction.</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
