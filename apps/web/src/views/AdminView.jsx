import { useEffect, useMemo, useState } from "react";
import ConfirmAction from "../components/ConfirmAction.jsx";
import { authApi, refreshWorkspace, useAuth } from "../auth.js";
import { Avatar, ROLE_LABEL } from "../components/UserMenu.jsx";
import PlatformIcon, { GoogleG } from "../components/PlatformIcon.jsx";
import AdminAnalytics from "./AdminAnalytics.jsx";
import AdminWaitlist from "./AdminWaitlist.jsx";
import AdminPartners from "./AdminPartners.jsx";
import AdminMusicCard from "../components/AdminMusicCard.jsx";
import { timeAgo } from "../components/ProjectTile.jsx";
import { CheckIcon, CopyIcon, ExternalIcon, LockIcon, CpuIcon, Spinner, PlusIcon, XIcon, FilmIcon, TrendIcon } from "../components/Icons.jsx";

const PLAN_OPTIONS = [["free", "Free"], ["creator", "Creator"], ["pro", "Pro"]];
const ROLE_OPTIONS = [["user", "Member"], ["staff", "Staff"], ["superadmin", "Super admin"]];

// ------------------------------------------------------------------ overview
function Stat({ label, value, hint, accent }) {
  return (
    <div className="card p-5">
      <p className="text-xs font-bold uppercase tracking-wider text-ink-400">{label}</p>
      <p className={`mt-2 font-display text-3xl font-bold tabular-nums ${accent || ""}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-400">{hint}</p>}
    </div>
  );
}

function Overview({ basePath }) {
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    authApi.admin.stats().then(setS).catch((e) => setError(e.message));
  }, []);
  if (error) return <p className="text-magenta">{error}</p>;
  if (!s) return <div className="grid place-items-center py-20 text-clay"><Spinner width="26" height="26" /></div>;
  const totalPlans = Object.values(s.plans).reduce((a, b) => a + b, 0) || 1;
  const planColor = { free: "bg-ink-400", creator: "bg-clay", pro: "bg-magenta" };
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Users" value={s.users.total.toLocaleString()} hint={`+${s.users.newLast7Days} in the last 7 days`} />
        <Stat label="Projects" value={s.projects.total.toLocaleString()} hint={`${s.projects.active} processing now`} />
        <Stat label="Queue" value={`${s.queue.running}/${s.queue.concurrency}`} hint={`${s.queue.queued} waiting`} accent="text-clay-600" />
        <Stat label="Channels connected" value={s.connectedAccounts.toLocaleString()} hint={`${s.users.suspended} suspended user${s.users.suspended === 1 ? "" : "s"}`} />
      </div>
      <div className="card p-6">
        <h3 className="font-display text-lg font-bold">Plans</h3>
        <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-cream-200">
          {PLAN_OPTIONS.map(([k]) => (
            <div key={k} className={`${planColor[k]} transition-all`} style={{ width: `${(100 * (s.plans[k] || 0)) / totalPlans}%` }} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-5 text-sm">
          {PLAN_OPTIONS.map(([k, label]) => (
            <span key={k} className="flex items-center gap-2 text-ink-600">
              <span className={`h-2.5 w-2.5 rounded-full ${planColor[k]}`} /> {label} <b className="tabular-nums text-ink">{s.plans[k] || 0}</b>
            </span>
          ))}
        </div>
      </div>
      <WaitlistSummary basePath={basePath} />
    </div>
  );
}

function WaitlistSummary({ basePath }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { authApi.admin.waitlist().then(setData).catch((e) => setError(e.message)); }, []);
  return (
    <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h3 className="font-display text-lg font-bold">Launch waitlist</h3>
        <p className="mt-1 text-sm text-ink-500">{error || (data ? `${data.counts.active.toLocaleString()} active email${data.counts.active === 1 ? "" : "s"} · ${data.counts.linked.toLocaleString()} linked to accounts` : "Loading sign-ups…")}</p>
      </div>
      <div className="flex flex-wrap gap-2"><a className="btn-ghost justify-center" href={`#${basePath}?tab=waitlist`}>Manage list</a><a className="btn-ghost justify-center" href="/api/admin/waitlist.csv">Export emails (CSV)</a></div>
    </div>
  );
}

// ------------------------------------------------------------------ users
function Select({ value, options, onChange, disabled }) {
  return (
    <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
      className="rounded-lg border border-line bg-paper px-2.5 py-1.5 text-sm font-semibold text-ink-700 focus:border-clay/60 focus:outline-none disabled:opacity-50">
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

const PRESETS = [100, 500, 1000, 2000];

// Top up (or set) a user's web or desktop credit balance.
function CreditsDialog({ u, onClose, onSave }) {
  const [balance, setBalance] = useState("web");
  const [mode, setMode] = useState("add");
  const [amount, setAmount] = useState("500");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const current = balance === "web" ? Number(u.credits) : Number(u.desktopCredits ?? 0);
  const n = parseInt(amount, 10);
  const valid = Number.isFinite(n) && (mode === "add" ? n > 0 && n <= 1_000_000 : n >= 0 && n <= 10_000_000);
  const after = valid ? (mode === "add" ? current + n : n) : current;
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  async function submit(e) {
    e.preventDefault();
    if (!valid) return;
    const key = mode === "add" ? (balance === "web" ? "addCredits" : "addDesktopCredits") : (balance === "web" ? "credits" : "desktopCredits");
    setBusy(true);
    setErr(null);
    const failed = await onSave({ [key]: n });
    if (failed) { setErr(failed); setBusy(false); }
  }
  const seg = (on) => `flex-1 rounded-full px-3 py-2 text-sm font-semibold transition-colors ${on ? "bg-paper text-ink shadow-sm" : "text-ink-500 hover:text-ink"}`;
  return (
    <div className="fixed inset-0 z-[90] grid place-items-end bg-night/50 backdrop-blur-sm sm:place-items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby={`cr-${u.id}`} onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-[1.5rem] bg-paper p-6 text-left shadow-lift sm:rounded-[1.5rem]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={`cr-${u.id}`} className="font-display text-xl font-bold">Credits for {u.name}</h2>
            <p className="truncate text-sm text-ink-400">{u.email}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-400 hover:bg-cream-100 hover:text-ink"><XIcon width="15" height="15" /></button>
        </div>

        <p className="label mt-5">Balance</p>
        <div className="flex gap-1 rounded-full bg-cream-100 p-1">
          <button type="button" className={seg(balance === "web")} onClick={() => { setBalance("web"); if (mode === "set") setAmount(String(u.credits)); }}>Web · {Number(u.credits).toLocaleString()}</button>
          <button type="button" className={seg(balance === "desktop")} onClick={() => { setBalance("desktop"); if (mode === "set") setAmount(String(u.desktopCredits ?? 0)); }}>Desktop · {Number(u.desktopCredits ?? 0).toLocaleString()}</button>
        </div>

        <p className="label mt-4">Action</p>
        <div className="flex gap-1 rounded-full bg-cream-100 p-1">
          <button type="button" className={seg(mode === "add")} onClick={() => { setMode("add"); setAmount("500"); }}>Add credits</button>
          <button type="button" className={seg(mode === "set")} onClick={() => { setMode("set"); setAmount(String(current)); }}>Set exact balance</button>
        </div>

        <label className="label mt-4" htmlFor={`cr-amt-${u.id}`}>{mode === "add" ? "Amount to add" : "New balance"}</label>
        <input id={`cr-amt-${u.id}`} type="number" inputMode="numeric" min={mode === "add" ? 1 : 0} autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} className="input py-3 tabular-nums" />
        {mode === "add" && (
          <div className="mt-2 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p} type="button" onClick={() => setAmount(String(p))}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition-colors ${String(p) === amount ? "border-clay bg-clay-100 text-clay-600" : "border-line text-ink-600 hover:border-clay/40"}`}>+{p.toLocaleString()}</button>
            ))}
          </div>
        )}

        <div className="mt-5 flex items-center justify-between rounded-xl bg-cream-50 px-4 py-3 text-sm">
          <span className="text-ink-500">{balance === "web" ? "Web" : "Desktop"} balance after</span>
          <span className="tabular-nums"><span className="text-ink-400">{current.toLocaleString()} → </span><b className="text-ink">{after.toLocaleString()}</b></span>
        </div>
        {err && <p className="mt-3 text-sm text-magenta">{err}</p>}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} className="btn-ghost flex-1 justify-center">Cancel</button>
          <button className="btn-primary flex-1" disabled={busy || !valid}>{busy && <Spinner width="16" height="16" />}{mode === "add" ? (valid ? `Add ${n.toLocaleString()} credits` : "Add credits") : "Save balance"}</button>
        </div>
      </form>
    </div>
  );
}

function UserRow({ u, me, onChange }) {
  const [busy, setBusy] = useState(false);
  const [topUp, setTopUp] = useState(false);
  const [err, setErr] = useState(null);
  const self = u.id === me.id;
  const patch = async (p) => {
    setBusy(true);
    setErr(null);
    try {
      const { user } = await authApi.admin.updateUser(u.id, p);
      onChange({ ...u, ...user });
      return null;
    } catch (e) {
      setErr(e.message);
      return e.message;
    } finally {
      setBusy(false);
    }
  };
  return (
    <tr className={`border-t border-line align-middle ${u.status === "suspended" ? "bg-magenta-100/40" : ""}`}>
      <td className="py-3 pl-5 pr-3">
        <div className="flex items-center gap-3">
          <Avatar name={u.name} size={36} />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 truncate font-semibold">
              {u.name} {self && <span className="rounded-full bg-cream-100 px-1.5 text-[10px] font-bold text-ink-500">YOU</span>}
              {u.googleLinked && <GoogleG size={13} />}
            </p>
            <p className="truncate text-xs text-ink-400">{u.email}</p>
          </div>
        </div>
        {err && <p className="mt-1 text-xs text-magenta">{err}</p>}
      </td>
      <td className="px-3"><Select value={u.plan} options={PLAN_OPTIONS} disabled={busy} onChange={(plan) => patch({ plan })} /></td>
      <td className="px-3">
        <Select value={u.role} options={ROLE_OPTIONS} disabled={busy || self || me.role !== "superadmin"} onChange={(role) => patch({ role })} />
      </td>
      <td className="px-3">
        <div className="flex items-center gap-3">
          <div className="tabular-nums leading-tight">
            <p className="font-semibold text-ink">{Number(u.credits).toLocaleString()} <span className="text-xs font-normal text-ink-400">web</span></p>
            <p className="text-xs text-ink-500">{Number(u.desktopCredits ?? 0).toLocaleString()} desktop</p>
          </div>
          <button type="button" disabled={busy} onClick={() => setTopUp(true)} aria-label={`Add credits for ${u.email}`}
            className="inline-flex items-center gap-1 rounded-full bg-clay-100 px-3 py-1.5 text-xs font-bold text-clay-600 transition-colors hover:bg-clay hover:text-white disabled:opacity-50">
            <PlusIcon width="13" height="13" /> Add
          </button>
        </div>
        {topUp && <CreditsDialog u={u} onClose={() => setTopUp(false)} onSave={async (p) => { const failed = await patch(p); if (!failed) setTopUp(false); return failed; }} />}
      </td>
      <td className="px-3 tabular-nums text-ink-600">{u.projects}</td>
      <td className="px-3 text-xs text-ink-500">{timeAgo(u.createdAt)}<br />{u.lastLoginAt ? `seen ${timeAgo(u.lastLoginAt)}` : "never logged in"}</td>
      <td className="py-3 pl-3 pr-5 text-right">
        {u.status === "active" ? (
          <ConfirmAction title={`Suspend ${u.name}?`} body="They'll be signed out immediately and can't sign in until you reactivate them." confirmLabel="Suspend"
            disabled={busy || self} onConfirm={() => patch({ status: "suspended" })}
            buttonClass="rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-ink-600 transition hover:border-magenta/40 hover:text-magenta disabled:opacity-40">
            Suspend
          </ConfirmAction>
        ) : (
          <button disabled={busy} onClick={() => patch({ status: "active" })}
            className="rounded-full bg-pine px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110">
            Reactivate
          </button>
        )}
      </td>
    </tr>
  );
}

function Users({ me }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => {
      authApi.admin.users(query, page).then(setData).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [query, page]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const replace = (u) => setData((d) => ({ ...d, users: d.users.map((x) => (x.id === u.id ? u : x)) }));

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input className="input max-w-sm py-2.5" placeholder="Search by name or email…" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        {data && <p className="text-sm text-ink-400">{data.total.toLocaleString()} user{data.total === 1 ? "" : "s"}</p>}
      </div>
      {error && <p className="text-magenta">{error}</p>}
      {!data ? (
        <div className="grid place-items-center py-20 text-clay"><Spinner width="26" height="26" /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-ink-400">
                <th className="py-3 pl-5 pr-3">User</th><th className="px-3">Plan</th><th className="px-3">Role</th>
                <th className="px-3">Credits</th><th className="px-3">Projects</th><th className="px-3">Joined</th><th className="py-3 pl-3 pr-5" />
              </tr>
            </thead>
            <tbody>{data.users.map((u) => <UserRow key={u.id} u={u} me={me} onChange={replace} />)}</tbody>
          </table>
          {data.users.length === 0 && <p className="p-8 text-center text-ink-400">No users match “{query}”.</p>}
        </div>
      )}
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-2 text-sm">
          <button className="btn-ghost px-3 py-1.5" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span className="text-ink-500">Page {page} of {pages}</span>
          <button className="btn-ghost px-3 py-1.5" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ platforms
const GROUPS = [
  { id: "google", title: "Google sign-in", desc: "Lets people create accounts and log in with Google.", icon: <GoogleG size={36} />,
    console: "https://console.cloud.google.com/apis/credentials", redirect: "google",
    steps: "Google Cloud → APIs & Services → Credentials → OAuth client (Web application)." },
  { id: "youtube", title: "YouTube", desc: "Users connect channels and publish Shorts.", icon: <PlatformIcon platform="youtube" size={36} />,
    console: "https://console.cloud.google.com/apis/library/youtube.googleapis.com", redirect: "youtube",
    steps: "Enable YouTube Data API v3, then create an OAuth client (Web). Request an audit + quota increase before launch." },
  { id: "tiktok", title: "TikTok", desc: "Users send clips to TikTok drafts or post directly.", icon: <PlatformIcon platform="tiktok" size={36} />,
    console: "https://developers.tiktok.com/apps", redirect: "tiktok",
    steps: "Create an app with Login Kit + Content Posting API. The redirect URI must be https." },
  { id: "meta", title: "Instagram + Facebook", desc: "Users publish Reels to Instagram and Facebook Pages.", icon: <span className="flex -space-x-2"><PlatformIcon platform="instagram" size={36} /><PlatformIcon platform="facebook" size={36} /></span>,
    console: "https://developers.facebook.com/apps", redirect: "meta",
    steps: "Create a Business app with Facebook Login + Instagram Graph API, then submit for App Review." },
  { id: "stripe", title: "Payments (Stripe)", desc: "Lets users upgrade to Creator or Pro with card payments.",
    icon: <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#635BFF] font-display text-lg font-extrabold text-white">S</span>,
    console: "https://dashboard.stripe.com/apikeys", redirect: "stripeWebhook", redirectLabel: "Webhook endpoint (events: checkout.session.completed, customer.subscription.deleted, invoice.paid)",
    steps: "Create two recurring prices (Creator, Pro) in Stripe, paste their price IDs, then add the webhook endpoint below and paste its signing secret." },
  { id: "turnstile", title: "Bot protection (Cloudflare Turnstile)", desc: "Stops bots from mass sign-ups, guest projects and waitlist spam.",
    icon: <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#F38020] text-white"><LockIcon width="18" height="18" /></span>,
    console: "https://dash.cloudflare.com/?to=/:account/turnstile", consoleLabel: "Cloudflare Turnstile",
    steps: "Free. In Cloudflare: Turnstile > Add widget, add rindrow.com (and your www domain), choose Managed. Paste the site key and secret key here. Real visitors usually see nothing; signed-in users are never checked." },
  { id: "stock", title: "B-roll stock footage", desc: "Free stock video cut into clips over what the speaker is talking about.",
    icon: <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#05A081] text-white"><FilmIcon width="18" height="18" /></span>,
    console: "https://www.pexels.com/api/", consoleLabel: "Pexels API",
    steps: "Free. Sign in at pexels.com/api and request a key (instant), paste it here. A Pixabay key (pixabay.com/api/docs) is an optional backup. Both allow commercial use with no attribution required." },
  { id: "trends", title: "Trend radar (YouTube Data API)", desc: "Shows users what is getting views this week in their niche, on the Trends page.",
    icon: <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#FF0000] text-white"><TrendIcon width="18" height="18" /></span>,
    console: "https://console.cloud.google.com/apis/library/youtube.googleapis.com", consoleLabel: "YouTube Data API v3",
    steps: "Free within YouTube's daily quota. In Google Cloud: enable YouTube Data API v3, then Credentials > Create credentials > API key, restrict it to that API, and paste it here. Results are cached 6 hours per niche. Without a key, Trends uses each user's connected YouTube channel." },
  { id: "ai", title: "AI: Claude (Anthropic)", desc: "Scores moments and writes titles, captions and hashtags.", icon: <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#D97757] text-white"><CpuIcon width="18" height="18" /></span>,
    console: "https://console.anthropic.com/settings/keys", steps: "Create an API key in the Anthropic Console. With both AI keys saved, each one backs up the other: if one fails during a job, RinDrow switches automatically." },
  { id: "gemini", title: "AI: Gemini (Google)", desc: "Same AI features, powered by Google Gemini.", icon: <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#1A73E8] text-white"><CpuIcon width="18" height="18" /></span>,
    console: "https://aistudio.google.com/apikey", steps: "Create an API key in Google AI Studio. Used for users who prefer Gemini, and as the backup when Claude is unavailable." },
];

function CopyField({ value }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-cream-50 px-3 py-2">
      <code className="min-w-0 flex-1 truncate text-xs text-ink-600">{value}</code>
      <button type="button" className="shrink-0 text-ink-400 hover:text-clay" title="Copy"
        onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ } }}>
        {copied ? <CheckIcon width="15" height="15" className="text-pine" /> : <CopyIcon width="15" height="15" />}
      </button>
    </div>
  );
}

function PlatformCard({ group, settings, redirectUrl, onSaved }) {
  const fields = settings.filter((s) => s.group === group.id);
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const configured = group.anyField ? fields.some((f) => f.set) : fields.filter((f) => !f.placeholder).every((f) => f.set);
  const dirty = Object.values(values).some((v) => v !== undefined && v !== "");

  async function save(patch) {
    setBusy(true);
    setMsg(null);
    try {
      const { settings: next } = await authApi.admin.saveSettings(patch);
      setValues({});
      onSaved(next);
      setMsg({ ok: true, text: "Saved and encrypted" });
      refreshWorkspace();
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card flex flex-col p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          {group.icon}
          <div>
            <h3 className="font-display text-lg font-bold">{group.title}</h3>
            <p className="text-sm text-ink-500">{group.desc}</p>
          </div>
        </div>
        <span className={`badge shrink-0 ${configured ? "border-pine/25 bg-pine-100 text-pine" : "border-line bg-cream-100 text-ink-500"}`}>
          {configured ? <><CheckIcon width="11" height="11" /> Enabled</> : "Not set"}
        </span>
      </div>

      <form className="mt-5 grid flex-1 gap-3" onSubmit={(e) => { e.preventDefault(); save(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ""))); }}>
        {fields.map((f) => (
          <div key={f.name}>
            <label className="label flex items-center gap-1.5">
              {f.secret && <LockIcon width="11" height="11" />} {f.label}
              {f.source === "env" && <span className="normal-case tracking-normal text-ink-400">(from .env)</span>}
            </label>
            {f.multiline ? (
              <textarea
                className="input h-28 resize-y font-mono text-[12px] leading-snug"
                autoComplete="off"
                spellCheck="false"
                value={values[f.name] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                placeholder={f.set ? `Saved ${f.masked}  (paste to replace)` : (f.placeholder || "Paste value")}
              />
            ) : (
              <input
                className="input font-mono text-[13px]"
                type={f.secret ? "password" : "text"}
                autoComplete="off"
                spellCheck="false"
                value={values[f.name] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                placeholder={f.secret ? (f.set ? `Saved ${f.masked}  (type to replace)` : (f.placeholder || "Paste secret")) : (f.value || f.placeholder || "Paste value")}
              />
            )}
          </div>
        ))}
        {redirectUrl && (
          <div>
            <p className="label">{group.redirectLabel || "Redirect URI (paste into the developer console)"}</p>
            <CopyField value={redirectUrl} />
          </div>
        )}
        <p className="text-xs leading-relaxed text-ink-400">{group.steps}</p>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          <button className="btn-primary px-5 py-2.5 text-sm" disabled={busy || !dirty}>{busy && <Spinner width="16" height="16" />} Save</button>
          <a href={group.console} target="_blank" rel="noreferrer" className="btn-ghost">{group.consoleLabel || "Open console"} <ExternalIcon width="14" height="14" /></a>
          {fields.some((f) => f.source === "saved") && (
            <span className="ml-auto">
              <ConfirmAction title={`Remove the ${group.title} keys?`} body="Features that rely on them stop working until you add keys again." confirmLabel="Remove"
                disabled={busy} onConfirm={() => save(Object.fromEntries(fields.map((f) => [f.name, ""])))}
                buttonClass="text-xs font-semibold text-ink-400 hover:text-magenta">
                Remove keys
              </ConfirmAction>
            </span>
          )}
        </div>
        {msg && <p className={`text-sm ${msg.ok ? "text-pine" : "text-magenta"}`}>{msg.text}</p>}
      </form>
    </div>
  );
}

function SignupDefaultCard({ settings, onSaved }) {
  const cur = settings.find((s) => s.name === "DEFAULT_SIGNUP_PLAN");
  const [plan, setPlan] = useState(cur?.value || "free");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function save(next) {
    setPlan(next);
    setBusy(true);
    setMsg(null);
    try {
      // Empty string clears the setting (back to the built-in "free" default).
      const { settings: s } = await authApi.admin.saveSettings({ DEFAULT_SIGNUP_PLAN: next === "free" ? "" : next });
      onSaved(s);
      setMsg({ ok: true, text: "Saved" });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
      setTimeout(() => setMsg(null), 2000);
    }
  }
  return (
    <div className="card mb-5 p-5">
      <h3 className="font-display text-lg font-bold">New-user defaults</h3>
      <p className="mt-1 text-sm text-ink-500">The plan every new sign-up starts on. A payment or a per-user change in the Users tab still overrides it.</p>
      <div className="mt-3 flex items-center gap-3">
        <Select value={plan} options={PLAN_OPTIONS} disabled={busy} onChange={save} />
        {msg && <span className={`text-sm ${msg.ok ? "text-pine" : "text-magenta"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}

function Toggle({ on, onChange, disabled, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50 ${on ? "bg-clay" : "bg-cream-200"}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${on ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}

// Explainer videos: who can use them, and the two ways to pay (each on or off).
function ExplainerCard({ settings, onSaved }) {
  const val = (n, d) => settings.find((s) => s.name === n)?.value || d;
  const hasRinDrowKey = !!settings.find((s) => s.name === "ANTHROPIC_API_KEY")?.set;
  const [credits, setCredits] = useState(val("EXPLAINER_CREDITS", "200"));
  const [cap, setCap] = useState(val("EXPLAINER_MANAGED_CAP", "3"));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const own = val("EXPLAINER_OWN_KEY", "on") === "on";
  const managed = val("EXPLAINER_MANAGED", "off") === "on";
  async function save(patch) {
    setBusy(true);
    setMsg(null);
    try {
      const { settings: next } = await authApi.admin.saveSettings(patch);
      onSaved(next);
      setMsg({ ok: true, text: "Saved" });
      refreshWorkspace();
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
      setTimeout(() => setMsg(null), 2500);
    }
  }
  const row = "flex items-start justify-between gap-4 border-t border-line py-4 first:border-t-0 first:pt-0";
  return (
    <div className="card mb-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold">Explainer videos</h3>
          <p className="mt-1 text-sm text-ink-500">Topic to animated explainer. Turn each way of paying on or off; with both off, explainers are hidden for everyone.</p>
        </div>
        <span className={`badge ${own || managed ? "border-pine/25 bg-pine-100 text-pine" : "border-line bg-cream-100 text-ink-500"}`}>{own || managed ? "On" : "Off"}</span>
      </div>
      <div className="mt-5">
        <div className={row}>
          <div><p className="font-semibold text-ink">Who can make explainers</p><p className="text-sm text-ink-500">Start with staff only while you test.</p></div>
          <Select value={val("EXPLAINER_ACCESS", "admins")} options={[["admins", "Staff only"], ["everyone", "Everyone"]]} disabled={busy}
            onChange={(v) => save({ EXPLAINER_ACCESS: v === "admins" ? "" : v })} />
        </div>
        <div className={row}>
          <div><p className="font-semibold text-ink">Users' own AI keys</p><p className="text-sm text-ink-500">Users connect their own AI key (Claude, or Gemini once the explainer sandbox is installed); usage is billed to their account, with a spending limit they choose.</p></div>
          <Toggle label="Users' own AI keys" on={own} disabled={busy} onChange={(on) => save({ EXPLAINER_OWN_KEY: on ? "" : "off" })} />
        </div>
        <div className={row}>
          <div className="min-w-0">
            <p className="font-semibold text-ink">RinDrow's key, paid with credits</p>
            <p className="text-sm text-ink-500">Runs on the AI keys below (Claude, or Gemini once the explainer sandbox is installed) and charges RinDrow credits. Credits come back automatically if a run fails.</p>
            {!hasRinDrowKey && <p className="mt-1 text-xs font-semibold text-[#b86e00]">Add the AI: Claude (Anthropic) key below first; until then this stays off for users.</p>}
          </div>
          <Toggle label="RinDrow's key, paid with credits" on={managed} disabled={busy} onChange={(on) => save({ EXPLAINER_MANAGED: on ? "on" : "" })} />
        </div>
        {managed && (
          <form className="grid gap-3 rounded-2xl bg-cream-50 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); save({ EXPLAINER_CREDITS: credits.trim() === "200" ? "" : credits.trim(), EXPLAINER_MANAGED_CAP: cap.trim() === "3" ? "" : cap.trim() }); }}>
            <label className="text-sm"><span className="label">Credits per explainer</span>
              <input className="input py-2.5 tabular-nums" inputMode="numeric" value={credits} onChange={(e) => setCredits(e.target.value)} /></label>
            <label className="text-sm"><span className="label">Spending cap per video (USD)</span>
              <input className="input py-2.5 tabular-nums" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} /></label>
            <button className="btn-primary px-5 py-2.5 text-sm" disabled={busy}>{busy && <Spinner width="16" height="16" />} Save</button>
          </form>
        )}
      </div>
      {msg && <p className={`mt-3 text-sm ${msg.ok ? "text-pine" : "text-magenta"}`}>{msg.text}</p>}
    </div>
  );
}

// Invite friends: credit rewards, on or off.
function InvitesCard({ settings, onSaved }) {
  const val = (n, d) => settings.find((s) => s.name === n)?.value || d;
  const on = val("INVITES", "on") === "on";
  const [f, setF] = useState({ INVITE_WELCOME: val("INVITE_WELCOME", "50"), INVITE_REWARD_SIGNUP: val("INVITE_REWARD_SIGNUP", "0"), INVITE_REWARD_PAID: val("INVITE_REWARD_PAID", "100"), INVITE_MONTHLY_CAP: val("INVITE_MONTHLY_CAP", "20") });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function save(patch) {
    setBusy(true);
    setMsg(null);
    try {
      const { settings: next } = await authApi.admin.saveSettings(patch);
      onSaved(next);
      setMsg({ ok: true, text: "Saved" });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
      setTimeout(() => setMsg(null), 2500);
    }
  }
  const fields = [
    ["INVITE_WELCOME", "Welcome credits for the friend", "50"],
    ["INVITE_REWARD_PAID", "Credits to the inviter when a friend pays", "100"],
    ["INVITE_REWARD_SIGNUP", "Credits to the inviter per sign-up", "0"],
    ["INVITE_MONTHLY_CAP", "Rewarded friends per inviter per 30 days", "20"],
  ];
  return (
    <div className="card mb-5 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-display text-lg font-bold">Invite friends</h3>
          <p className="mt-1 text-sm text-ink-500">Every user gets a personal link (Invite friends page). Rewards are RinDrow credits, added automatically, each counted once. Rewarding sign-ups alone invites fake accounts, so it starts at 0.</p>
        </div>
        <Toggle label="Invite friends" on={on} disabled={busy} onChange={(v) => save({ INVITES: v ? "" : "off" })} />
      </div>
      {on && (
        <form className="mt-4 grid gap-3 rounded-2xl bg-cream-50 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(Object.fromEntries(fields.map(([k, , d]) => [k, String(f[k]).trim() === d ? "" : String(f[k]).trim()]))); }}>
          {fields.map(([k, label]) => (
            <label key={k} className="text-sm"><span className="label">{label}</span>
              <input className="input py-2.5 tabular-nums" inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
          ))}
          <div className="sm:col-span-2"><button className="btn-primary px-5 py-2.5 text-sm" disabled={busy}>{busy && <Spinner width="16" height="16" />} Save rewards</button></div>
        </form>
      )}
      {msg && <p className={`mt-3 text-sm ${msg.ok ? "text-pine" : "text-magenta"}`}>{msg.text}</p>}
    </div>
  );
}

function FreeWatermarkCard() {
  return (
    <div className="card mb-5 p-5"><h3 className="font-display text-lg font-bold">Watermark policy</h3><p className="mt-1 text-sm text-ink-500">Watermarks are optional for every plan during launch. Users can choose their own logo or no watermark.</p></div>
  );
}

function YouTubeDownloadsCard({ settings, onSaved }) {
  const cookieSet = settings.find((s) => s.name === "YTDLP_COOKIES");
  const proxySet = settings.find((s) => s.name === "YTDLP_PROXY");
  const clientCur = settings.find((s) => s.name === "YTDLP_PLAYER_CLIENT");
  const potCur = settings.find((s) => s.name === "YTDLP_POT_URL");
  const [pot, setPot] = useState(potCur?.value || "");
  const [cookies, setCookies] = useState("");
  const [proxy, setProxy] = useState("");
  const [client, setClient] = useState(clientCur?.value || "default,android,web_safari,tv");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function save(patch, after) {
    setBusy(true);
    setMsg(null);
    try {
      const { settings: s } = await authApi.admin.saveSettings(patch);
      onSaved(s);
      setMsg({ ok: true, text: "Saved" });
      after?.();
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
      setTimeout(() => setMsg(null), 4000);
    }
  }
  const saveCookies = () => {
    if (cookies && !/youtube\.com/i.test(cookies)) { setMsg({ ok: false, text: "That paste has no youtube.com lines. Export cookies for youtube.com." }); return; }
    save({ YTDLP_COOKIES: cookies }, () => setCookies(""));
  };
  return (
    <div className="card mb-5 p-5">
      <h3 className="font-display text-lg font-bold">YouTube link downloads</h3>
      <p className="mt-1 text-sm text-ink-500">
        YouTube blocks server IPs (“confirm you’re not a bot”). Paste a <b>cookies.txt</b> from a signed-in Google account (use a spare one) so RinDrow can download YouTube links. Stored encrypted; handed to the downloader in memory only.
      </p>
      <details className="mt-2 text-xs text-ink-500">
        <summary className="cursor-pointer font-semibold text-ink-600">How to export cookies.txt</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-4">
          <li>Install “Get cookies.txt LOCALLY” (Chrome/Edge) or “cookies.txt” (Firefox).</li>
          <li>In an incognito window, sign in to youtube.com with a spare account, then open youtube.com/robots.txt (stops the cookies refreshing).</li>
          <li>Click the extension → Export for <b>youtube.com only</b>. Copy the file’s contents and paste below. Close the window <b>without signing out</b>.</li>
        </ol>
      </details>
      <label className="label mt-3">Cookies {cookieSet?.set && <span className="text-pine">· saved {cookieSet.masked}</span>}</label>
      <textarea className="input min-h-[120px] font-mono text-xs" placeholder="# Netscape HTTP Cookie File&#10;.youtube.com  TRUE  /  ..." value={cookies} onChange={(e) => setCookies(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button className="btn-primary px-4 py-2 text-sm" disabled={busy || !cookies} onClick={saveCookies}>Save cookies</button>
        {cookieSet?.set && <button className="btn-ghost px-3 py-2 text-xs" disabled={busy} onClick={() => save({ YTDLP_COOKIES: "" })}>Remove</button>}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Residential proxy (optional) {proxySet?.set && <span className="text-pine">· set</span>}</label>
          <div className="flex gap-2">
            <input className="input" placeholder="http://user:pass@host:port" value={proxy} onChange={(e) => setProxy(e.target.value)} />
            <button className="btn-ghost shrink-0 px-3 py-2 text-xs" disabled={busy || !proxy} onClick={() => save({ YTDLP_PROXY: proxy }, () => setProxy(""))}>Save</button>
          </div>
        </div>
        <div>
          <label className="label">Player client (optional)</label>
          <div className="flex gap-2">
            <input className="input" placeholder="default,android,web_safari,tv" value={client} onChange={(e) => setClient(e.target.value)} />
            <button className="btn-ghost shrink-0 px-3 py-2 text-xs" disabled={busy} onClick={() => save({ YTDLP_PLAYER_CLIENT: client })}>Save</button>
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className="label">Proof-of-origin token helper (optional)</label>
          <div className="flex gap-2">
            <input className="input" placeholder="http://127.0.0.1:4416" value={pot} onChange={(e) => setPot(e.target.value)} />
            <button className="btn-ghost shrink-0 px-3 py-2 text-xs" disabled={busy} onClick={() => save({ YTDLP_POT_URL: pot.trim() })}>Save</button>
          </div>
          <p className="mt-1 text-xs text-ink-400">The downloader's recommended fix for the bot check on servers: run the free bgutil helper on the server (see docs/DEPLOYMENT.md) and put its address here. RinDrow also tries other YouTube methods, then your proxy, automatically before giving up.</p>
        </div>
      </div>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-pine" : "text-magenta"}`}>{msg.text}</p>}
      <p className="mt-3 text-xs text-ink-400">Also run <code className="rounded bg-cream-100 px-1">pip install -U yt-dlp</code> on the server and restart, so the extractor is current.</p>
    </div>
  );
}

function Platforms() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    authApi.admin.settings().then(setData).catch((e) => setError(e.message));
  }, []);
  if (error) return <p className="text-magenta">{error}</p>;
  if (!data) return <div className="grid place-items-center py-20 text-clay"><Spinner width="26" height="26" /></div>;
  return (
    <div>
      <SignupDefaultCard settings={data.settings} onSaved={(settings) => setData((d) => ({ ...d, settings }))} />
      <YouTubeDownloadsCard settings={data.settings} onSaved={(settings) => setData((d) => ({ ...d, settings }))} />
      <FreeWatermarkCard />
      <AdminMusicCard />
      <ExplainerCard settings={data.settings} onSaved={(settings) => setData((d) => ({ ...d, settings }))} />
      <InvitesCard settings={data.settings} onSaved={(settings) => setData((d) => ({ ...d, settings }))} />
      <div className="mb-5 flex items-start gap-3 rounded-2xl border border-clay/20 bg-clay-100/50 p-4 text-sm text-ink-600">
        <LockIcon width="18" height="18" className="mt-0.5 shrink-0 text-clay" />
        <p>These are <b>your</b> developer app keys. Users never see them; they just click <b>Connect</b>. Keys are encrypted in the database (AES-256-GCM) and secrets are never sent back to the browser.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        {GROUPS.map((g) => (
          <PlatformCard key={g.id} group={g} settings={data.settings} redirectUrl={g.redirect ? data.redirects[g.redirect] : null}
            onSaved={(settings) => setData((d) => ({ ...d, settings }))} />
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ shell
export default function AdminView({ params, basePath = "/admin" }) {
  const { user, isSuperAdmin } = useAuth();
  const tabs = useMemo(() => [
    ["overview", "Overview"], ["analytics", "Analytics"], ["waitlist", "Waitlist"], ["partners", "Partners"], ["users", "Users"], ...(isSuperAdmin ? [["platforms", "Platforms & keys"]] : []),
  ], [isSuperAdmin]);
  const requested = params?.get("tab");
  const tab = tabs.some(([k]) => k === requested) ? requested : "overview";
  if (!user) return null;

  return (
    <div className="wrap pb-20 pt-6 sm:pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="kicker">{ROLE_LABEL[user.role]}</p>
          <h1 className="page-title mt-1">Admin portal</h1>
        </div>
      </div>
      <div className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map(([k, label]) => (
          <a key={k} href={`#${basePath}?tab=${k}`}
            className={`-mb-px whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition ${tab === k ? "border-clay text-ink" : "border-transparent text-ink-400 hover:text-ink"}`}>
            {label}
          </a>
        ))}
      </div>
      {tab === "overview" && <Overview basePath={basePath} />}
      {tab === "analytics" && <AdminAnalytics />}
      {tab === "waitlist" && <AdminWaitlist />}
      {tab === "partners" && <AdminPartners />}
      {tab === "users" && <Users me={user} />}
      {tab === "platforms" && isSuperAdmin && <Platforms />}
    </div>
  );
}
