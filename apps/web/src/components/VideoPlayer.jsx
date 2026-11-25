import { useCallback, useEffect, useRef, useState } from "react";

// ReelForge's own player: brand scrubber, big play state, speed, volume,
// fullscreen and hotkeys. Native controls are never shown, so there is no
// browser download menu; `protect` also blocks the context menu (guests).

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

const I = {
  play: <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.9-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z" fill="currentColor" />,
  pause: <g fill="currentColor"><rect x="6" y="4.5" width="4.2" height="15" rx="1.3" /><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.3" /></g>,
  replay: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" /><path d="M3 4v4.5h4.5" /></g>,
  vol: <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" /><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18.5 6.5a8 8 0 0 1 0 11" /></g>,
  mute: <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" /><path d="m16 9.5 5 5M21 9.5l-5 5" /></g>,
  full: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></g>,
  exit: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></g>,
  back: <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 6.5 5.5 12l5.5 5.5M18.5 6.5 13 12l5.5 5.5" /></g>,
  fwd: <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m13 6.5 5.5 5.5-5.5 5.5M5.5 6.5 11 12l-5.5 5.5" /></g>,
  dl: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" /></g>,
};
const Svg = ({ icon, size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{icon}</svg>;

function Btn({ label, onClick, children, className = "" }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/90 transition hover:bg-white/15 hover:text-white active:scale-90 ${className}`}>
      {children}
    </button>
  );
}

export default function VideoPlayer({
  src, poster, autoPlay = true, loop = false, protect = false, hotkeys = true, onDownload, className = "", videoClassName = "",
}) {
  const wrapRef = useRef(null);
  const videoRef = useRef(null);
  const barRef = useRef(null);
  const hideTimer = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem("rf_vol") ?? 1));
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [full, setFull] = useState(false);
  const [showUi, setShowUi] = useState(true);
  const [hover, setHover] = useState(null); // { x, t } over the scrubber
  const [scrubbing, setScrubbing] = useState(false);
  const [flash, setFlash] = useState(null); // centre feedback icon

  const v = () => videoRef.current;

  // ---------------------------------------------------------------- actions
  const toggle = useCallback(() => {
    const el = v();
    if (!el) return;
    if (el.paused || el.ended) { el.play().catch(() => {}); setFlash("play"); }
    else { el.pause(); setFlash("pause"); }
  }, []);
  const seekBy = useCallback((d) => {
    const el = v();
    if (!el) return;
    el.currentTime = Math.min(Math.max(0, el.currentTime + d), el.duration || 0);
    setFlash(d < 0 ? "back" : "fwd");
  }, []);
  const toggleMute = useCallback(() => {
    const el = v();
    if (!el) return;
    el.muted = !el.muted;
    if (!el.muted && el.volume === 0) el.volume = 0.6;
  }, []);
  const toggleFull = useCallback(() => {
    const w = wrapRef.current;
    if (!w) return;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else if (w.requestFullscreen) w.requestFullscreen().catch(() => {});
    else v()?.webkitEnterFullscreen?.(); // iOS Safari
  }, []);
  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (v()) v().playbackRate = next;
  };
  const setVol = (val) => {
    const el = v();
    if (!el) return;
    el.volume = val;
    el.muted = val === 0;
  };

  // ---------------------------------------------------------------- auto-hide UI
  const poke = useCallback(() => {
    setShowUi(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setShowUi(false);
    }, 2400);
  }, []);
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  useEffect(() => { if (!playing) setShowUi(true); else poke(); }, [playing, poke]);
  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(null), 500);
    return () => clearTimeout(t);
  }, [flash]);

  // ---------------------------------------------------------------- media events
  useEffect(() => {
    const el = v();
    if (!el) return undefined;
    el.volume = Math.min(1, Math.max(0, volume));
    el.playbackRate = speed;
    const on = {
      play: () => { setPlaying(true); setEnded(false); },
      pause: () => setPlaying(false),
      ended: () => { setPlaying(false); setEnded(true); },
      waiting: () => setWaiting(true),
      playing: () => setWaiting(false),
      canplay: () => setWaiting(false),
      timeupdate: () => setTime(el.currentTime),
      durationchange: () => setDuration(el.duration || 0),
      loadedmetadata: () => setDuration(el.duration || 0),
      progress: () => {
        const b = el.buffered;
        if (b.length) setBuffered(b.end(b.length - 1));
      },
      volumechange: () => {
        setMuted(el.muted);
        setVolume(el.volume);
        localStorage.setItem("rf_vol", String(el.volume));
      },
    };
    Object.entries(on).forEach(([k, fn]) => el.addEventListener(k, fn));
    return () => Object.entries(on).forEach(([k, fn]) => el.removeEventListener(k, fn));
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset state on a new source.
  useEffect(() => { setTime(0); setDuration(0); setBuffered(0); setEnded(false); setWaiting(false); }, [src]);

  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // ---------------------------------------------------------------- hotkeys
  useEffect(() => {
    if (!hotkeys) return undefined;
    const onKey = (e) => {
      const t = e.target;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === " " || k === "k") { e.preventDefault(); toggle(); poke(); }
      else if (k === "m") { toggleMute(); poke(); }
      else if (k === "f") toggleFull();
      else if (k === "j" || (e.shiftKey && e.key === "ArrowLeft")) { e.preventDefault(); e.stopImmediatePropagation(); seekBy(-5); poke(); }
      else if (k === "l" || (e.shiftKey && e.key === "ArrowRight")) { e.preventDefault(); e.stopImmediatePropagation(); seekBy(5); poke(); }
      else if (/^[0-9]$/.test(k) && v()?.duration) { v().currentTime = (Number(k) / 10) * v().duration; poke(); }
    };
    window.addEventListener("keydown", onKey, true); // capture: beats the modal's arrow-key browsing
    return () => window.removeEventListener("keydown", onKey, true);
  }, [hotkeys, toggle, toggleMute, toggleFull, seekBy, poke]);

  // ---------------------------------------------------------------- scrubbing
  const timeAt = (clientX) => {
    const r = barRef.current.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    return { f, x: f * r.width, t: f * (duration || 0) };
  };
  const onBarDown = (e) => {
    if (!duration) return;
    e.preventDefault();
    barRef.current.setPointerCapture?.(e.pointerId);
    setScrubbing(true);
    v().currentTime = timeAt(e.clientX).t;
  };
  const onBarMove = (e) => {
    if (!duration) return;
    const p = timeAt(e.clientX);
    setHover(p);
    if (scrubbing) v().currentTime = p.t;
  };
  const onBarUp = (e) => {
    setScrubbing(false);
    barRef.current.releasePointerCapture?.(e.pointerId);
  };
  const onBarKey = (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); seekBy(-1); }
    if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); seekBy(1); }
  };

  const pct = duration ? (100 * time) / duration : 0;
  const bufPct = duration ? Math.min(100, (100 * buffered) / duration) : 0;
  const uiVisible = showUi || !playing || scrubbing;
  const volIcon = muted || volume === 0 ? I.mute : I.vol;

  return (
    <div
      ref={wrapRef}
      className={`group/player relative isolate flex select-none items-center justify-center overflow-hidden bg-black ${uiVisible ? "" : "cursor-none"} ${className}`}
      onPointerMove={poke}
      onPointerLeave={() => playing && setShowUi(false)}
      onContextMenu={protect ? (e) => e.preventDefault() : undefined}
    >
      <video
        ref={videoRef}
        key={src}
        src={src}
        poster={poster}
        autoPlay={autoPlay}
        loop={loop}
        playsInline
        preload="metadata"
        disablePictureInPicture={protect}
        controlsList="nodownload noplaybackrate"
        onClick={toggle}
        onDoubleClick={toggleFull}
        className={`block h-full w-full object-contain ${videoClassName}`}
      />

      {/* Centre states: big play, buffering, replay, tap feedback */}
      {waiting && playing && (
        <span className="pointer-events-none absolute grid h-16 w-16 place-items-center">
          <span className="h-12 w-12 animate-spin rounded-full border-[3px] border-white/20 border-t-white" />
        </span>
      )}
      {!playing && !waiting && (
        <button type="button" onClick={toggle} aria-label={ended ? "Replay" : "Play"}
          className="absolute grid h-[72px] w-[72px] place-items-center rounded-full bg-gradient-to-br from-clay via-magenta to-honey text-white shadow-[0_18px_40px_-10px_rgba(255,45,122,0.75)] ring-4 ring-white/15 transition hover:scale-105 active:scale-95">
          <Svg icon={ended ? I.replay : I.play} size={ended ? 30 : 34} />
        </button>
      )}
      {flash && playing && (
        <span key={flash + time} className="pointer-events-none absolute grid h-16 w-16 animate-pop-in place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm">
          <Svg icon={I[flash]} size={28} />
        </span>
      )}

      {/* Control bar */}
      <div
        className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-2.5 pt-10 transition-opacity duration-300 ${uiVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Scrubber */}
        <div
          ref={barRef}
          role="slider"
          tabIndex={0}
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${fmt(time)} of ${fmt(duration)}`}
          onPointerDown={onBarDown}
          onPointerMove={onBarMove}
          onPointerUp={onBarUp}
          onPointerLeave={() => !scrubbing && setHover(null)}
          onKeyDown={onBarKey}
          className="group/bar relative flex h-5 cursor-pointer touch-none items-center"
        >
          <div className={`relative w-full overflow-hidden rounded-full bg-white/20 transition-[height] ${scrubbing || hover ? "h-[6px]" : "h-[4px]"}`}>
            <div className="absolute inset-y-0 left-0 bg-white/30" style={{ width: `${bufPct}%` }} />
            {hover && <div className="absolute inset-y-0 left-0 bg-white/25" style={{ width: `${hover.f * 100}%` }} />}
            <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-clay via-magenta to-honey" style={{ width: `${pct}%` }} />
          </div>
          <span
            className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_4px_rgba(255,45,122,0.35)] transition-transform ${scrubbing || hover ? "scale-100" : "scale-0 group-focus-visible/bar:scale-100"}`}
            style={{ left: `${pct}%` }}
          />
          {hover && (
            <span className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-white"
              style={{ left: Math.min(Math.max(hover.x, 18), (barRef.current?.clientWidth || 0) - 18) }}>
              {fmt(hover.t)}
            </span>
          )}
        </div>

        {/* Buttons */}
        <div className="mt-1 flex items-center gap-0.5">
          <Btn label={playing ? "Pause (k)" : ended ? "Replay" : "Play (k)"} onClick={toggle}>
            <Svg icon={playing ? I.pause : ended ? I.replay : I.play} />
          </Btn>
          <Btn label="Back 5s (j)" onClick={() => seekBy(-5)} className="hidden sm:grid"><Svg icon={I.back} size={18} /></Btn>
          <Btn label="Forward 5s (l)" onClick={() => seekBy(5)} className="hidden sm:grid"><Svg icon={I.fwd} size={18} /></Btn>

          <div className="group/vol flex items-center">
            <Btn label={muted ? "Unmute (m)" : "Mute (m)"} onClick={toggleMute}><Svg icon={volIcon} /></Btn>
            <input
              type="range" min="0" max="1" step="0.05" aria-label="Volume"
              value={muted ? 0 : volume}
              onChange={(e) => setVol(Number(e.target.value))}
              className="rf-range w-0 opacity-0 transition-all duration-200 focus:w-20 focus:opacity-100 group-hover/vol:w-20 group-hover/vol:opacity-100"
              style={{ "--fill": `${(muted ? 0 : volume) * 100}%` }}
            />
          </div>

          <span className="ml-1.5 whitespace-nowrap text-xs font-bold tabular-nums text-white">
            {fmt(time)} <span className="font-semibold text-white/50">/ {fmt(duration)}</span>
          </span>

          <span className="flex-1" />

          <button type="button" onClick={cycleSpeed} aria-label={`Playback speed ${speed}x`} title="Playback speed"
            className="h-7 rounded-full px-2.5 text-xs font-extrabold tabular-nums text-white/90 ring-1 ring-white/25 transition hover:bg-white/15 hover:text-white">
            {speed}x
          </button>
          {onDownload && <Btn label="Download" onClick={onDownload}><Svg icon={I.dl} size={19} /></Btn>}
          <Btn label={full ? "Exit full screen (f)" : "Full screen (f)"} onClick={toggleFull}><Svg icon={full ? I.exit : I.full} size={19} /></Btn>
        </div>
      </div>
    </div>
  );
}
