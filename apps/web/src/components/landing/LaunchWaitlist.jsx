import { useState } from "react";
import { ArrowRight, CheckIcon } from "../Icons.jsx";
import { refreshAuth } from "../../auth.js";
import { humanHeaders } from "../HumanCheck.jsx";

// `source` tags where a sign-up came from: "landing", or ?ref=... on the shared /waitlist link.
export default function LaunchWaitlist({ source = "landing", page = false }) {
  const [form, setForm] = useState({ email: "", name: "", consent: false, website: "" });
  const [state, setState] = useState({ busy: false, error: "", success: "" });

  async function submit(e) {
    e.preventDefault();
    setState({ busy: true, error: "", success: "" });
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST", headers: { "Content-Type": "application/json", ...humanHeaders() },
        body: JSON.stringify({ ...form, source }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't join the list. Please try again.");
      await refreshAuth();
      setState({ busy: false, error: "", success: data.message || "You're on the list. We'll be in touch." });
      setForm({ email: "", name: "", consent: false, website: "" });
    } catch (err) {
      setState({ busy: false, error: err.message, success: "" });
    }
  }

  return (
    <section id="waitlist" className={`wrap scroll-mt-24 ${page ? "py-8 sm:py-14" : "py-20 sm:py-28"}`}>
      <div className="mx-auto grid w-full max-w-6xl overflow-hidden rounded-[1.5rem] border border-line bg-paper shadow-soft lg:grid-cols-[1fr_0.9fr]">
        <div className="p-6 sm:p-8 lg:p-10 2xl:p-12">
          <p className="kicker">Launch list</p>
          <h2 className="h-section mt-4 text-3xl sm:text-5xl">Get Creator access when RinDrow launches.</h2>
          <p className="mt-4 max-w-xl leading-relaxed text-ink-500">Join the list with your email. When you create an account using the same address, we’ll link it and unlock the Creator plan with 1,000 credits for launch. Already have an account? Sign in first, then join with that email.</p>
          <form onSubmit={submit} className="mt-7 space-y-3" noValidate>
            <label className="sr-only" htmlFor="waitlist-name">Name (optional)</label>
            <input id="waitlist-name" className="input py-3" autoComplete="name" placeholder="Your name (optional)" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <label className="sr-only" htmlFor="waitlist-email">Email address</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input id="waitlist-email" className="input min-w-0 flex-1 py-3" type="email" autoComplete="email" placeholder="you@example.com" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <button data-analytics="waitlist_submit" className="btn-primary shrink-0 px-6" disabled={state.busy || !form.consent}>{state.busy ? "Joining…" : "Join the list"}<ArrowRight width="17" height="17" /></button>
            </div>
            <div className="sr-only" aria-hidden="true"><label htmlFor="waitlist-website">Website</label><input id="waitlist-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} /></div>
            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-ink-500">
              <input type="checkbox" className="mt-0.5 accent-[#6C47FF]" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} />
              <span>I agree to receive RinDrow launch and early-access emails. I can request removal of my waitlist details through the Privacy Policy.</span>
            </label>
            {state.error && <p role="alert" className="text-sm font-semibold text-magenta">{state.error}</p>}
            {state.success && <p role="status" className="flex items-center gap-2 text-sm font-semibold text-pine"><CheckIcon width="17" height="17" />{state.success}</p>}
          </form>
          <p className="mt-3 text-xs text-ink-400">No password or payment details. Your email is stored securely in the RinDrow database.</p>
        </div>
        <div className="relative isolate flex min-h-[390px] flex-col justify-between overflow-hidden p-6 text-cream-50 sm:p-8 lg:min-h-full lg:p-10 2xl:p-12">
          <img src="/brand/waitlist-studio.jpg" alt="RinDrow Creator Studio" className="absolute inset-0 -z-20 h-full w-full object-cover object-center" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-night/75" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-night/70 via-night/30 to-night/55" />
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/75">Early access includes</p>
            <ul className="mt-7 space-y-5">
              {["Creator plan access", "1,000 launch credits", "The same email links your account automatically"].map((item) => <li key={item} className="flex max-w-md gap-3 text-sm font-semibold text-white"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-clay text-white"><CheckIcon width="14" height="14" /></span>{item}</li>)}
            </ul>
          </div>
          <p className="mt-10 max-w-lg border-t border-white/25 pt-5 text-xs leading-relaxed text-white/85">We’ll use this address for launch and early-access updates. Account sign-up later with this email connects you to your waitlist entry.</p>
        </div>
      </div>
    </section>
  );
}
