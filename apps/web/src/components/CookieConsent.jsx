import { useEffect, useState } from "react";

const KEY = "rf_cookie_consent";

export default function CookieConsent() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(KEY)) setShow(true);
    } catch {
      /* storage blocked — just don't nag */
    }
  }, []);

  function decide(value) {
    try { localStorage.setItem(KEY, value); } catch { /* ignore */ }
    setShow(false);
  }

  if (!show) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 p-4 sm:p-6">
      <div className="glass mx-auto flex max-w-3xl flex-col items-start gap-4 p-4 sm:flex-row sm:items-center sm:p-5 animate-fade-up">
        <p className="flex-1 text-sm leading-relaxed text-ink-600">
          We use a few essential cookies to keep you signed in and remember your preferences. See our{" "}
          <a href="#" className="font-medium text-clay underline-offset-2 hover:underline">cookie policy</a>.
        </p>
        <div className="flex shrink-0 gap-2">
          <button onClick={() => decide("declined")} className="btn-ghost">Decline</button>
          <button onClick={() => decide("accepted")} className="btn-primary px-5 py-2.5 text-sm">Accept</button>
        </div>
      </div>
    </div>
  );
}
