import { useEffect, useState } from "react";
import { api } from "../api.js";
import { PlatformBadge } from "./PublishingView.jsx";
import { Spinner, TrashIcon, ArrowRight, CheckIcon, LockIcon } from "../components/Icons.jsx";
import { timeAgo } from "../components/ProjectTile.jsx";

const PROVIDER_INFO = {
  youtube: { platforms: ["youtube"], blurb: "Upload Shorts to your channel. Scheduling uses YouTube's own publish time." },
  tiktok: { platforms: ["tiktok"], blurb: "Send to your TikTok drafts (default) or post directly once your app is audited." },
  meta: { platforms: ["instagram", "facebook"], blurb: "Instagram Reels (professional accounts) and Facebook Page Reels." },
};

export default function AccountsView({ params }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const flashOk = params?.get("connected");
  const flashErr = params?.get("error");

  const load = () => api.accounts().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function disconnect(a) {
    if (!window.confirm(`Disconnect ${a.name}? Scheduled posts to it will fail.`)) return;
    await api.disconnect(a.id).catch((e) => alert(e.message));
    load();
  }

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <h1 className="page-title">Accounts</h1>
      <p className="mt-1 text-sm text-ink-500">Connect platforms once; publish any clip in one click. Tokens are encrypted on this server and never sent to the browser.</p>

      {flashOk && <p className="mt-5 flex animate-fade-up items-center gap-2 rounded-xl border border-pine/25 bg-pine-100 px-4 py-3 text-sm text-pine"><CheckIcon width="16" height="16" /> Connected: {flashOk}</p>}
      {(flashErr || error) && <p className="mt-5 animate-fade-up rounded-xl border border-magenta/30 bg-magenta-100 px-4 py-3 text-sm text-magenta">{flashErr || error}</p>}

      {!data ? (
        <div className="grid place-items-center py-24 text-clay"><Spinner width="28" height="28" /></div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {data.providers.map((p, i) => (
              <div key={p.id} className="card flex animate-fade-up flex-col p-5" style={{ animationDelay: `${i * 70}ms` }}>
                <div className="flex gap-1.5">{PROVIDER_INFO[p.id]?.platforms.map((pl) => <PlatformBadge key={pl} platform={pl} />)}</div>
                <h3 className="mt-3 font-semibold">{p.label}</h3>
                <p className="mt-1 flex-1 text-sm text-ink-500">{PROVIDER_INFO[p.id]?.blurb}</p>
                {p.configured ? (
                  <a href={api.connectUrl(p.id)} className="btn-primary mt-4 px-5 py-2.5 text-sm">Connect <ArrowRight width="16" height="16" /></a>
                ) : (
                  <div className="mt-4 rounded-xl border border-line bg-cream-50 p-3 text-xs text-ink-500">
                    <p className="mb-1 flex items-center gap-1 font-semibold text-ink-600"><LockIcon width="12" height="12" /> Not set up on this server</p>
                    {p.setupHint}
                  </div>
                )}
              </div>
            ))}
          </div>

          <h2 className="mt-12 text-xl font-semibold">Connected</h2>
          {!data.accounts.length ? (
            <p className="mt-3 text-sm text-ink-500">Nothing connected yet.</p>
          ) : (
            <ul className="mt-4 grid gap-3 lg:grid-cols-2">
              {data.accounts.map((a) => (
                <li key={a.id} className="card flex animate-slide-in items-center gap-4 p-4">
                  {a.avatar ? <img src={a.avatar} alt="" className="h-10 w-10 rounded-full object-cover" /> : <PlatformBadge platform={a.platform} />}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate font-medium"><PlatformBadge platform={a.platform} small /> {a.name} <span className="text-sm font-normal text-ink-400">{a.handle}</span></p>
                    <p className="text-xs text-ink-400">
                      connected {timeAgo(a.createdAt)}
                      {a.status !== "ok" && <span className="ml-2 text-clay-600">· needs attention: {a.statusMessage}. Reconnect to fix.</span>}
                    </p>
                  </div>
                  <button onClick={() => disconnect(a)} className="btn-ghost px-3 py-2 text-xs hover:text-clay-600"><TrashIcon width="14" height="14" /> Disconnect</button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
