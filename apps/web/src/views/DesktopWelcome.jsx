import { useEffect, useState } from "react";
import slideOne from "../../../desktop/splash/slide1.jpg";
import slideTwo from "../../../desktop/splash/slide2.jpg";
import slideThree from "../../../desktop/splash/slide3.jpg";
import slideFour from "../../../desktop/splash/slide4.jpg";
import slideFive from "../../../desktop/splash/slide5.jpg";
import { ArrowRight, CheckIcon, XIcon } from "../components/Icons.jsx";

const INTRO_SLIDES = [
  { image: slideOne, eyebrow: "Your editing workspace", title: "Bring in the long video.", text: "Start with a podcast, interview, stream or recording." },
  { image: slideTwo, eyebrow: "Find the moments", title: "Let RinDrow find the story.", text: "Surface strong moments and shape them into vertical clips." },
  { image: slideThree, eyebrow: "Make it yours", title: "Give every clip your style.", text: "Choose captions, framing, colours and brand details." },
  { image: slideFour, eyebrow: "Edit with control", title: "Review before you export.", text: "Refine your clips in a workspace built for creators." },
  { image: slideFive, eyebrow: "Ready to publish", title: "Create once. Share everywhere.", text: "Export polished shorts for the platforms you use." },
];

export default function DesktopWelcome() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slideIndex, setSlideIndex] = useState(0);
  useEffect(() => {
    const removeError = window.desktopApi?.onAuthError?.((message) => { setBusy(false); setError(message); });
    const removeCanceled = window.desktopApi?.onAuthCanceled?.(() => { setBusy(false); setError(""); });
    return () => { removeError?.(); removeCanceled?.(); };
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setSlideIndex((current) => (current + 1) % INTRO_SLIDES.length), 6500);
    return () => window.clearInterval(timer);
  }, []);
  const signIn = async (mode) => {
    setBusy(true);
    setError("");
    try {
      await window.desktopApi.startSignIn(mode);
    } catch (e) {
      setError(e.message || "Could not open secure sign-in.");
      setBusy(false);
    }
  };
  const cancelSignIn = async () => {
    await window.desktopApi?.cancelSignIn?.();
    setBusy(false);
    setError("");
  };

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-[#f6f5fb] px-5 py-10 text-ink">
      <div className="absolute inset-x-0 top-0 h-1 bg-[#6c47ff]" />
      <div className="w-full max-w-[1080px] overflow-hidden rounded-[28px] border border-line bg-white shadow-[0_28px_90px_-48px_rgba(15,11,30,.38)] md:grid md:grid-cols-[.92fr_1.08fr]">
        <section className="relative flex min-h-[540px] flex-col justify-between overflow-hidden bg-[#0b0720] p-8 text-white sm:p-11" aria-label="RinDrow introduction">
          {INTRO_SLIDES.map((slide, index) => <div key={slide.image} aria-hidden="true" className={`absolute inset-0 transition-opacity duration-700 ${index === slideIndex ? "opacity-100" : "opacity-0"}`}>
            <img src={slide.image} alt="" className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-[#0b0720]/55" />
          </div>)}
          <div className="relative z-10 flex min-h-[440px] flex-col justify-between">
            <img src="/brand/logo-light.png" alt="RinDrow" className="h-9 w-fit" />
            <div className="pb-5 pt-16">
              <p className="text-xs font-bold uppercase tracking-[.22em] text-white/70">{INTRO_SLIDES[slideIndex].eyebrow}</p>
              <h1 className="mt-4 max-w-md text-4xl font-extrabold leading-[1.04] tracking-[-.045em] sm:text-5xl">{INTRO_SLIDES[slideIndex].title}</h1>
              <p className="mt-4 max-w-sm text-sm leading-6 text-white/80">{INTRO_SLIDES[slideIndex].text}</p>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2" aria-label={`Slide ${slideIndex + 1} of ${INTRO_SLIDES.length}`}>
                {INTRO_SLIDES.map((slide, index) => <button key={slide.image} type="button" onClick={() => setSlideIndex(index)} aria-label={`Show introduction slide ${index + 1}`} aria-current={index === slideIndex ? "true" : undefined} className={`h-2 rounded-full transition-all ${index === slideIndex ? "w-7 bg-white" : "w-2 bg-white/50 hover:bg-white/80"}`} />)}
              </div>
              <span className="text-xs font-semibold tabular-nums text-white/75">0{slideIndex + 1} / 0{INTRO_SLIDES.length}</span>
            </div>
          </div>
        </section>
        <section className="flex min-h-[540px] flex-col justify-center p-8 sm:p-12 lg:p-16">
          <p className="text-xs font-bold uppercase tracking-[.2em] text-[#6c47ff]">Welcome to RinDrow</p>
          <h2 className="mt-3 text-3xl font-extrabold tracking-[-.04em]">Make this your studio.</h2>
          <p className="mt-3 max-w-md text-sm leading-6 text-ink-500">Continue in your browser to sign in or create an account securely. RinDrow will bring you back here when you’re done.</p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            <button type="button" disabled={busy} onClick={() => signIn("login")} className="btn-primary py-3.5">Sign in<ArrowRight width="17" height="17" /></button>
            <button type="button" disabled={busy} onClick={() => signIn("signup")} className="btn-ghost py-3.5">Create account</button>
          </div>
          {busy && <div className="mt-4 flex items-center justify-between rounded-xl border border-line bg-[#faf9fd] px-4 py-3">
            <span className="text-sm text-ink-500">Finish signing in in your browser.</span>
            <button type="button" onClick={cancelSignIn} className="inline-flex items-center gap-1.5 text-sm font-bold text-ink-700 hover:text-ink"><XIcon width="16" height="16" />Cancel</button>
          </div>}
          {error && <p role="alert" className="mt-4 rounded-xl border border-magenta/25 bg-magenta-100 px-4 py-3 text-sm text-magenta">{error}</p>}
          <p className="mt-7 text-xs leading-5 text-ink-400">You’ll sign in on rindrow.com. Your password is never entered into the desktop app.</p>
        </section>
      </div>
      <p className="absolute bottom-4 text-xs text-ink-400">RinDrow for Windows</p>
    </main>
  );
}
