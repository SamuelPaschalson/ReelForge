import { Children, useEffect, useRef, useState } from "react";

// Lightweight scroll-motion toolkit for the marketing pages. No dependencies:
// one shared rAF-throttled scroll loop, IntersectionObserver for reveals, and
// transforms/opacity only (GPU-friendly, never moves an element's hover area).
// Everything turns off for prefers-reduced-motion.

export const reducedMotion = () =>
  typeof window === "undefined" || !("IntersectionObserver" in window) ||
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- shared scroll loop
const subs = new Set();
let ticking = false;
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    subs.forEach((fn) => fn());
  });
}
export function onScrollFrame(fn) {
  return subscribe(fn);
}
function subscribe(fn) {
  if (!subs.size) {
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
  }
  subs.add(fn);
  fn();
  return () => {
    subs.delete(fn);
    if (!subs.size) {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    }
  };
}

// Progress of an element through the viewport: 0 when its top meets the
// viewport bottom, 1 when its bottom meets the viewport top.
export function useScrollProgress(ref, apply) {
  useEffect(() => {
    if (reducedMotion()) return undefined;
    return subscribe(() => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      const p = Math.min(1, Math.max(0, (vh - r.top) / (vh + r.height)));
      apply(p, r, vh);
    });
  }, [ref, apply]);
}

// ---------------------------------------------------------------- reveal
const VARIANTS = {
  up: "translate3d(0,40px,0)",
  down: "translate3d(0,-40px,0)",
  left: "translate3d(-56px,0,0)",
  right: "translate3d(56px,0,0)",
  zoom: "scale(0.92)",
  pop: "translate3d(0,24px,0) scale(0.9)",
};

export function useInView(ref, { once = true, margin = "0px 0px -10% 0px", threshold = 0.12 } = {}) {
  const [inView, setInView] = useState(() => reducedMotion());
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const el = ref.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        setInView(true);
        if (once) io.disconnect();
      } else if (!once) setInView(false);
    }, { threshold, rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, once, margin, threshold]);
  return inView;
}

export function Reveal({ children, delay = 0, variant = "up", duration = 900, blur = true, className = "", as: Tag = "div", style }) {
  const ref = useRef(null);
  const shown = useInView(ref);
  return (
    <Tag
      ref={ref}
      className={className}
      style={{
        ...style,
        opacity: shown ? 1 : 0,
        transform: shown ? "none" : VARIANTS[variant] || VARIANTS.up,
        filter: shown || !blur ? "none" : "blur(8px)",
        transition: `opacity ${duration}ms cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform ${duration}ms cubic-bezier(0.16,1,0.3,1) ${delay}ms, filter ${duration}ms cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
        willChange: shown ? "auto" : "opacity, transform, filter",
      }}
    >
      {children}
    </Tag>
  );
}

// Children reveal one after another.
export function Stagger({ children, step = 90, delay = 0, variant = "up", className = "", itemClassName = "" }) {
  return (
    <div className={className}>
      {Children.toArray(children).map((child, i) => (
        <Reveal key={child.key ?? i} delay={delay + i * step} variant={variant} className={itemClassName}>{child}</Reveal>
      ))}
    </div>
  );
}

// Words rise out of a mask one by one (headings). Accepts plain text plus
// optional highlighted tail: <SplitText text="Stop editing clips." accent="Start posting them." />
export function SplitText({ text, accent, accentClass = "text-gradient", className = "", as: Tag = "h2", delay = 0, step = 55, instant = false }) {
  const ref = useRef(null);
  const seen = useInView(ref);
  const shown = instant || seen;
  const words = [...text.split(" ").filter(Boolean).map((w) => [w, false]), ...(accent ? accent.split(" ").filter(Boolean).map((w) => [w, true]) : [])];
  return (
    <Tag ref={ref} className={className} aria-label={[text, accent].filter(Boolean).join(" ")}>
      {words.map(([w, hi], i) => (
        <span key={i} aria-hidden="true" className="inline-block overflow-hidden pb-[0.08em] align-bottom">
          <span
            className={`inline-block ${hi ? accentClass : ""}`}
            style={{
              transform: shown ? "none" : "translate3d(0,105%,0) rotate(4deg)",
              opacity: shown ? 1 : 0,
              transition: `transform 900ms cubic-bezier(0.16,1,0.3,1) ${delay + i * step}ms, opacity 700ms ease ${delay + i * step}ms`,
            }}
          >
            {w}
          </span>
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </Tag>
  );
}

// Animates the number inside a label ("4", "~17s", "$0", "2 fps") when visible.
export function CountUp({ value, duration = 1400, className = "" }) {
  const ref = useRef(null);
  const shown = useInView(ref);
  const m = String(value).match(/^(\D*)(\d+(?:\.\d+)?)(.*)$/);
  const target = m ? parseFloat(m[2]) : 0;
  const [n, setN] = useState(() => (reducedMotion() || !m ? target : 0));
  useEffect(() => {
    if (!shown || !m || reducedMotion()) return undefined;
    let raf;
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / duration);
      setN(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return <span ref={ref} className={className}>{value}</span>;
  const decimals = (m[2].split(".")[1] || "").length;
  return <span ref={ref} className={className}>{m[1]}{n.toFixed(decimals)}{m[3]}</span>;
}

// Thin gradient bar showing how far down the page you are.
export function ScrollProgress() {
  const ref = useRef(null);
  useEffect(() => {
    if (reducedMotion()) return undefined;
    return subscribe(() => {
      const el = ref.current;
      if (!el) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      el.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    });
  }, []);
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[3px]">
      <div ref={ref} className="h-full origin-left bg-clay" style={{ transform: "scaleX(0)" }} />
    </div>
  );
}

// Cursor-following glow for cards: add className="spotlight" to any card
// inside a <SpotlightArea>. Only paints a background, never moves the card.
export function SpotlightArea({ children, className = "" }) {
  // At most one update per frame: pointer events fire far faster than the screen redraws.
  const frame = { id: 0, card: null, x: 0, y: 0 };
  const onMove = (e) => {
    const card = e.target.closest?.(".spotlight");
    if (!card) return;
    Object.assign(frame, { card, x: e.clientX, y: e.clientY });
    if (frame.id) return;
    frame.id = requestAnimationFrame(() => {
      frame.id = 0;
      const r = frame.card.getBoundingClientRect();
      frame.card.style.setProperty("--mx", `${Math.round(frame.x - r.left)}px`);
      frame.card.style.setProperty("--my", `${Math.round(frame.y - r.top)}px`);
    });
  };
  return <div className={className} onPointerMove={onMove}>{children}</div>;
}
