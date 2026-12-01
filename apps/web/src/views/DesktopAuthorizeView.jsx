import { useEffect, useState } from "react";
import { useAuth } from "../auth.js";
import { navigate } from "../router.js";
import { Spinner } from "../components/Icons.jsx";

export default function DesktopAuthorizeView({ params }) {
  const { user, loading } = useAuth();
  const [error, setError] = useState("");
  const challenge = params?.get("challenge") || "";
  const state = params?.get("state") || "";

  useEffect(() => {
    if (loading) return;
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || !/^[A-Za-z0-9_-]{32,128}$/.test(state)) {
      setError("This desktop sign-in request is invalid. Return to RinDrow and try again.");
      return;
    }
    if (!user) {
      const next = `/desktop-authorize?challenge=${encodeURIComponent(challenge)}&state=${encodeURIComponent(state)}`;
      navigate(`/login?next=${encodeURIComponent(next)}`);
      return;
    }
    let alive = true;
    fetch("/api/desktop/authorize", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challenge, state }),
    }).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Could not authorize RinDrow Desktop.");
      if (alive) window.location.assign(data.redirect);
    }).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [user, loading, challenge, state]);

  return (
    <main className="grid min-h-screen place-items-center bg-[#f6f5fb] px-5 py-10">
      <section className="w-full max-w-lg rounded-[28px] border border-line bg-white p-8 text-center shadow-soft sm:p-12">
        <img src="/brand/mark.png" alt="" className="mx-auto h-14 w-14" />
        <h1 className="mt-6 text-2xl font-extrabold tracking-tight">Connect RinDrow Desktop</h1>
        {error ? <><p role="alert" className="mt-3 text-sm leading-6 text-magenta">{error}</p><a className="btn-primary mt-6" href="https://rindrow.com/#/projects">Return to RinDrow</a></> : <><p className="mt-3 text-sm leading-6 text-ink-500">Your account will be securely linked to the Windows app. You can close this page after RinDrow opens.</p><div className="mt-7 inline-flex items-center gap-3 text-sm font-semibold text-ink-500"><Spinner width="18" height="18" /> Waiting for account authorization</div></>}
      </section>
    </main>
  );
}
