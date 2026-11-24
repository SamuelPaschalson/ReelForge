import { useEffect, useState } from "react";
import { ArrowUpIcon } from "./Icons.jsx";

// Floating "back to top" button. Appears after scrolling down; the ring around
// it fills with scroll progress so it doubles as a reading-position indicator.
export default function ScrollToTop() {
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);
  const [covered, setCovered] = useState(false); // a footer with its own "back to top" is on screen

  useEffect(() => {
    const els = document.querySelectorAll("[data-scrolltop-hide]");
    if (!els.length || !("IntersectionObserver" in window)) return undefined;
    const seen = new Set();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target)));
      setCovered(seen.size > 0);
    }, { rootMargin: "0px 0px -120px 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []); // App remounts this per route (key), so each page is observed once

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const y = window.scrollY;
      setVisible(y > 500);
      setProgress(max > 0 ? Math.min(1, y / max) : 0);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const r = 22;
  const c = 2 * Math.PI * r;

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Scroll to top"
      title="Back to top"
      className={`group fixed bottom-5 right-5 z-30 grid h-14 w-14 place-items-center rounded-full bg-night text-cream-50 shadow-lift ring-1 ring-white/10 transition-all duration-300 hover:-translate-y-1 sm:bottom-8 sm:right-8 ${
        visible && !covered ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"
      }`}
    >
      <svg viewBox="0 0 52 52" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="sttGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FF2D7A" />
            <stop offset="1" stopColor="#FFA41B" />
          </linearGradient>
        </defs>
        <circle cx="26" cy="26" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3" />
        <circle cx="26" cy="26" r={r} fill="none" stroke="url(#sttGrad)" strokeWidth="3" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - progress)} />
      </svg>
      <ArrowUpIcon width="20" height="20" className="relative transition-transform duration-300 group-hover:-translate-y-0.5" />
    </button>
  );
}
