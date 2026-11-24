import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.js";
import PlatformIcon from "../components/PlatformIcon.jsx";
import { Spinner, TrashIcon, ArrowRight, CheckIcon, LockIcon, ShareIcon } from "../components/Icons.jsx";
import { timeAgo } from "../components/ProjectTile.jsx";

const PROVIDER_INFO = {
  youtube: { platforms: ["youtube"], title: "YouTube", blurb: "Publish Shorts to your channel, now or on a schedule." },
  tiktok: { platforms: ["tiktok"], title: "TikTok", blurb: "Send clips to your TikTok drafts or post directly." },
  meta: { platforms: ["instagram", "facebook"], title: "Instagram & Facebook", blurb: "Reels on Instagram professional accounts and Facebook Pages." },
};

function ProviderCard({ p, count, isAdmin, adminPath, index }) {
  const info = PROVIDER_INFO[p.id] || { platforms: [p.id], title: p.label, blurb: "" };
  return (
    <div className="card flex animate-fade-up flex-col p-6 transition hover:-translate-y-0.5 hover:shadow-lift" style={{ animationDelay: `${index * 70}ms` }}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex -space-x-2">
          {info.platforms.map((pl) => <PlatformIcon key={pl} platform={pl} size={48} className="ring-4 ring-paper" />)}
        </div>
        {count > 0 && <span className="badge border-pine/25 bg-pine-100 text-pine"><CheckIcon width="11" height="11" /> {count} connected</span>}
      </div>
      <h3 className="mt-5 font-display text-xl font-bold">{info.title}</h3>
      <p className="mt-1.5 flex-1 text-sm leading-relaxed text-ink-500">{info.blurb}</p>
      {p.configured ? (
        <a href={api.connectUrl(p.id)} className="btn-primary mt-6 py-3 text-sm">
          {count > 0 ? "Connect another" : "Connect"} <ArrowRight width="16" height="16" />
        </a>
      ) : isAdmin ? (
        <a href={`#/${adminPath}?tab=platforms`} className="mt-6 flex items-center justify-center gap-2 rounded-full border border-dashed border-clay/40 bg-clay-100/40 py-3 text-sm font-semibold text-clay-600 transition hover:bg-clay-100">
          <LockIcon width="14" height="14" /> Set up in Admin
        </a>
      ) : (
        <span className="mt-6 flex items-center justify-center gap-2 rounded-full border border-line bg-cream-50 py-3 text-sm font-semibold text-ink-400">
          Coming soon
        </span>
      )}
    </div>
  );
}

export default function AccountsView({ params }) {
  const { isAdmin, workspace } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [removing, setRemoving] = useState(null);
  const flashOk = params?.get("connected");
  const flashErr = params?.get("error");

  const load = () => api.accounts().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function disconnect(a) {
    if (!window.confirm(`Disconnect ${a.name}? Scheduled posts to it will fail.`)) return;
    setRemoving(a.id);
    try {
      await api.disconnect(a.id);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setRemoving(null);
    }
  }

  const countFor = (providerId) => {
    const pls = PROVIDER_INFO[providerId]?.platforms || [providerId];
    return (data?.accounts || []).filter((a) => pls.includes(a.platform)).length;
  };

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-8 max-w-2xl">
        <h1 className="page-title">Channels</h1>
        <p className="mt-2 text-ink-500">Connect your channels once, then publish or schedule any clip in one click. You sign in with each platform directly. We never see your passwords.</p>
      </div>

      {flashOk && <p className="mb-6 flex animate-fade-up items-center gap-2 rounded-xl border border-pine/25 bg-pine-100 px-4 py-3 text-sm font-semibold text-pine"><CheckIcon width="16" height="16" /> Connected {flashOk}</p>}
      {(flashErr || error) && <p className="mb-6 animate-fade-up rounded-xl border border-magenta/30 bg-magenta-100 px-4 py-3 text-sm text-magenta">{flashErr || error}</p>}

      {!data ? (
        <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-3">
            {data.providers.map((p, i) => <ProviderCard key={p.id} p={p} count={countFor(p.id)} isAdmin={isAdmin} adminPath={workspace?.adminPath || "admin"} index={i} />)}
          </div>

          <div className="mt-12 flex items-end justify-between gap-3">
            <h2 className="font-display text-xl font-bold">Your connected channels</h2>
            {data.accounts.length > 0 && <span className="text-sm text-ink-400">{data.accounts.length} total</span>}
          </div>

          {!data.accounts.length ? (
            <div className="card mt-4 flex flex-col items-center px-6 py-12 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-clay-100 text-clay"><ShareIcon width="24" height="24" /></span>
              <p className="mt-4 font-semibold">No channels connected yet</p>
              <p className="mt-1 max-w-sm text-sm text-ink-500">Connect one above and your clips can go straight from ReelForge to your audience.</p>
            </div>
          ) : (
            <ul className="mt-4 grid gap-3 lg:grid-cols-2">
              {data.accounts.map((a) => (
                <li key={a.id} className="card flex animate-slide-in items-center gap-4 p-4">
                  <div className="relative shrink-0">
                    {a.avatar ? <img src={a.avatar} alt="" className="h-12 w-12 rounded-full object-cover" referrerPolicy="no-referrer" /> : <PlatformIcon platform={a.platform} size={48} />}
                    {a.avatar && <PlatformIcon platform={a.platform} size={20} className="absolute -bottom-1 -right-1 ring-2 ring-paper" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{a.name} {a.handle && <span className="font-normal text-ink-400">{a.handle}</span>}</p>
                    {a.status === "ok" ? (
                      <p className="flex items-center gap-1.5 text-xs text-ink-400"><span className="h-1.5 w-1.5 rounded-full bg-pine" /> Healthy · connected {timeAgo(a.createdAt)}</p>
                    ) : (
                      <p className="text-xs text-magenta">Needs attention: {a.statusMessage || "reconnect to fix"}</p>
                    )}
                  </div>
                  {a.status !== "ok" && (
                    <a href={api.connectUrl(a.platform === "instagram" || a.platform === "facebook" ? "meta" : a.platform)} className="btn-primary px-4 py-2 text-xs">Reconnect</a>
                  )}
                  <button onClick={() => disconnect(a)} disabled={removing === a.id} className="btn-ghost px-3 py-2 text-xs hover:border-magenta/40 hover:text-magenta" aria-label={`Disconnect ${a.name}`}>
                    {removing === a.id ? <Spinner width="14" height="14" /> : <TrashIcon width="14" height="14" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
