import { useEffect, useState } from "react";
import slideNeon from "../../../desktop/splash/slide6.jpg";
import slideScene from "../../../desktop/splash/slide7.jpg";
import slideOne from "../../../desktop/splash/slide1.jpg";
import slideFour from "../../../desktop/splash/slide4.jpg";
import { ArrowRight, XIcon, UserIcon, PlusIcon, TargetIcon, LayersIcon, ShareIcon, GaugeIcon } from "../components/Icons.jsx";
import PlatformIcon from "../components/PlatformIcon.jsx";

// First screen of the desktop app: what RinDrow does, and sign-in (in the browser).
const wideNeon = "/brand/neon-studio.jpg";
const FEATURES = [
  [TargetIcon, "Auto clip", "The best moments"],
  [LayersIcon, "Smart layouts", "Every speaker framed"],
  [ShareIcon, "Auto publish", "To every platform"],
  [GaugeIcon, "Track results", "See what works"],
];
const CLIPS = [[slideScene, "youtube"], [slideOne, "tiktok"], [slideFour, "instagram"]];

export default function DesktopWelcome() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const removeError = window.desktopApi?.onAuthError?.((message) => { setBusy(false); setError(message); });
    const removeCanceled = window.desktopApi?.onAuthCanceled?.(() => { setBusy(false); setError(""); });
    return () => { removeError?.(); removeCanceled?.(); };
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
    <main className="relative min-h-screen overflow-hidden bg-[#0B0720] text-white">
      {/* one soft photo far in the background, heavily dimmed: depth without gradient text */}
      <img src={slideNeon} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-[0.12] blur-2xl" />
      <div className="relative mx-auto grid min-h-screen max-w-[1240px] items-center gap-10 px-8 py-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-14 lg:px-12">
        {/* left: the pitch */}
        <section aria-label="About RinDrow">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <img src="/brand/logo-light.png" alt="RinDrow" className="h-10 w-auto" />
            <p className="text-[11px] font-bold uppercase tracking-[0.42em] text-white/70">
              Create <span className="text-honey">·</span> Edit <span className="text-[#8466FF]">·</span> Publish
            </p>
          </div>
          <h1 className="mt-9 max-w-xl font-display text-4xl font-extrabold leading-[1.06] tracking-[-0.035em] sm:text-5xl">
            Turn one long video into a <span className="text-[#A48BFF]">month of shorts.</span>
          </h1>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-white/70">
            Find the best moments, frame every speaker, add captions and sound, and post to YouTube, TikTok, Instagram and Facebook.
          </p>

          <ul className="mt-8 grid max-w-xl grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            {FEATURES.map(([Icon, title, text]) => (
              <li key={title}>
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/[0.07] text-[#B9A6FF] ring-1 ring-white/10"><Icon width="19" height="19" /></span>
                <p className="mt-2.5 text-sm font-bold">{title}</p>
                <p className="text-xs text-white/55">{text}</p>
              </li>
            ))}
          </ul>

          {/* the product in one picture: a long video in, vertical clips out */}
          <div className="mt-10 flex items-end gap-4">
            <div className="relative w-[46%] max-w-[300px] overflow-hidden rounded-2xl ring-1 ring-white/15">
              <img src={wideNeon} alt="" className="aspect-[16/10] w-full object-cover" />
              <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-bold tabular-nums">42:18</span>
            </div>
            <ArrowRight width="22" height="22" className="mb-12 shrink-0 text-white/50" />
            <div className="flex gap-2.5">
              {CLIPS.map(([img, platform], i) => (
                <div key={platform} className={`relative w-[74px] overflow-hidden rounded-xl ring-1 ring-white/15 sm:w-[86px] ${i === 1 ? "-translate-y-3" : ""}`}>
                  <img src={img} alt="" className="aspect-[9/16] w-full object-cover" />
                  <PlatformIcon platform={platform} size={22} className="absolute right-1.5 top-1.5 shadow" />
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* right: sign in */}
        <section className="rounded-[1.75rem] border border-white/10 bg-white/[0.06] p-8 backdrop-blur-xl sm:p-10" aria-label="Sign in">
          <h2 className="text-center font-display text-3xl font-extrabold tracking-tight">Welcome to RinDrow</h2>
          <p className="mt-2 text-center text-sm text-white/65">Sign in to continue, or create a free account.</p>
          <div className="mt-8 grid gap-3">
            <button type="button" disabled={busy} onClick={() => signIn("login")}
              className="inline-flex items-center justify-center gap-2.5 rounded-full bg-[#6C47FF] px-6 py-3.5 font-semibold text-white transition-colors hover:bg-[#5A34F0] disabled:opacity-60">
              <UserIcon width="18" height="18" /> Sign in to your account
            </button>
            <button type="button" disabled={busy} onClick={() => signIn("signup")}
              className="inline-flex items-center justify-center gap-2.5 rounded-full border border-white/25 px-6 py-3.5 font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-60">
              <PlusIcon width="18" height="18" /> Create a free account
            </button>
          </div>
          {busy && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-white/[0.07] px-4 py-3">
              <span className="text-sm text-white/75">Finish signing in in your browser.</span>
              <button type="button" onClick={cancelSignIn} className="inline-flex items-center gap-1.5 text-sm font-bold text-white hover:text-white/80"><XIcon width="16" height="16" />Cancel</button>
            </div>
          )}
          {error && <p role="alert" className="mt-4 rounded-xl border border-magenta/40 bg-magenta/15 px-4 py-3 text-sm text-white">{error}</p>}

          <div className="my-7 flex items-center gap-3 text-xs text-white/45"><span className="h-px flex-1 bg-white/15" />Secure sign-in in your browser<span className="h-px flex-1 bg-white/15" /></div>
          <div className="flex items-center justify-center gap-3 text-xs text-white/60">
            <PlatformIcon platform="google" size={20} /> Email or Google, on rindrow.com
          </div>

          <div className="mt-7 flex items-center gap-3 rounded-2xl bg-white/[0.05] p-3.5 ring-1 ring-white/10">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#6C47FF] font-display font-extrabold">2×</span>
            <p className="text-xs leading-relaxed text-white/70"><b className="text-white">Twice the usage on desktop.</b> Your plan's processing credits are doubled in the app.</p>
          </div>

          <p className="mt-7 text-center text-xs leading-relaxed text-white/50">
            By continuing, you agree to RinDrow's{" "}
            <button type="button" onClick={() => window.desktopApi?.openExternal?.("https://rindrow.com/terms")} className="font-semibold text-[#B9A6FF] hover:underline">Terms of Service</button> and{" "}
            <button type="button" onClick={() => window.desktopApi?.openExternal?.("https://rindrow.com/privacy")} className="font-semibold text-[#B9A6FF] hover:underline">Privacy Policy</button>.
            Your password is never entered in the app.
          </p>
        </section>
      </div>
    </main>
  );
}
