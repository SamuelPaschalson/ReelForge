import { useEffect, useState } from "react";
import { api } from "../api.js";
import { CheckIcon, CopyIcon, ShareIcon, Spinner, UserIcon, BoltIcon } from "../components/Icons.jsx";

const MESSAGE = "I make my short videos with RinDrow. Join with my link and get bonus credits:";

export default function InviteView() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { api.invite().then(setData).catch((e) => setError(e.message)); }, []);

  if (error) return <div className="wrap py-24 text-center text-magenta">{error}</div>;
  if (!data) return <div className="grid place-items-center py-40 text-clay"><Spinner width="28" height="28" /></div>;
  if (!data.on) return <div className="wrap py-24 text-center text-ink-500">Invites aren't available right now.</div>;

  const copy = async () => { try { await navigator.clipboard.writeText(data.link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* blocked */ } };
  const text = encodeURIComponent(`${MESSAGE} ${data.link}`);
  const shares = [
    ["WhatsApp", `https://wa.me/?text=${text}`],
    ["X", `https://x.com/intent/post?text=${text}`],
    ["Facebook", `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(data.link)}`],
    ["Email", `mailto:?subject=${encodeURIComponent("Try RinDrow")}&body=${text}`],
  ];
  const canNativeShare = typeof navigator !== "undefined" && !!navigator.share;
  const steps = [
    [ShareIcon, "Share your link", "Send it to friends, post it, or add it to your bio."],
    [UserIcon, "They join", data.welcome ? `They get ${data.welcome.toLocaleString()} bonus credits when they sign up.` : "They sign up with your link."],
    [BoltIcon, "You earn credits", [data.rewardSignup ? `${data.rewardSignup.toLocaleString()} credits when they sign up` : null, data.rewardPaid ? `${data.rewardPaid.toLocaleString()} credits when they upgrade to a paid plan` : null].filter(Boolean).join(", and ") || "Rewards are coming soon."],
  ];

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-8 max-w-2xl animate-fade-up">
        <h1 className="page-title">Invite friends</h1>
        <p className="mt-2 text-lg text-ink-500">Share RinDrow and earn credits{data.rewardPaid ? ` (${data.rewardPaid.toLocaleString()} for every friend who upgrades)` : ""}.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="card animate-fade-up p-6 sm:p-7" style={{ animationDelay: "60ms" }}>
          <p className="label">Your invite link</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="input flex min-w-0 flex-1 items-center py-3 font-mono text-sm text-ink-600"><span className="truncate">{data.link}</span></div>
            <button type="button" onClick={copy} className="btn-primary shrink-0 cursor-pointer justify-center px-5 py-3">
              {copied ? <><CheckIcon width="16" height="16" /> Copied</> : <><CopyIcon width="16" height="16" /> Copy link</>}
            </button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {canNativeShare && (
              <button type="button" onClick={() => navigator.share({ title: "RinDrow", text: MESSAGE, url: data.link }).catch(() => {})}
                className="btn-ghost cursor-pointer px-4 py-2 text-sm"><ShareIcon width="14" height="14" /> Share</button>
            )}
            {shares.map(([name, href]) => (
              <a key={name} href={href} target="_blank" rel="noreferrer" className="rounded-full border border-line bg-paper px-4 py-2 text-sm font-semibold text-ink-600 transition-all hover:-translate-y-0.5 hover:border-clay/40 hover:text-ink">{name}</a>
            ))}
          </div>

          <div className="mt-7 grid grid-cols-3 gap-3">
            {[["Friends joined", data.joined.toLocaleString()], ["Upgraded", data.paid.toLocaleString()], ["Credits earned", data.earned.toLocaleString()]].map(([k, v], i) => (
              <div key={k} className="animate-rise rounded-2xl bg-cream-50 p-4" style={{ animationDelay: `${120 + i * 60}ms` }}>
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">{k}</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-ink">{v}</p>
              </div>
            ))}
          </div>
        </div>

        <aside className="card animate-fade-up p-6" style={{ animationDelay: "120ms" }}>
          <p className="font-semibold">How it works</p>
          <ol className="mt-4 space-y-4">
            {steps.map(([Icon, h, t]) => (
              <li key={h} className="flex gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-clay-100 text-clay"><Icon width="17" height="17" /></span>
                <span className="text-sm text-ink-500"><b className="block text-ink">{h}</b>{t}</span>
              </li>
            ))}
          </ol>
          <p className="mt-5 border-t border-line pt-4 text-xs leading-relaxed text-ink-400">
            Credits are added automatically. Rewards count for friends who are new to RinDrow{data.monthlyCap ? `, up to ${data.monthlyCap} rewarded friends every 30 days` : ""}. Inviting yourself or creating fake accounts cancels rewards.
          </p>
        </aside>
      </div>
    </div>
  );
}
