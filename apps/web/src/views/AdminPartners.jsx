import { useEffect, useState } from "react";
import { authApi } from "../auth.js";
import { timeAgo } from "../components/ProjectTile.jsx";
import ConfirmAction from "../components/ConfirmAction.jsx";
import { CheckIcon, CopyIcon, DownloadIcon, InfoIcon, PlusIcon, Spinner, XIcon } from "../components/Icons.jsx";

const KIND_LABEL = { creator: "Creator", promoter: "Promoter", collaborator: "Collaborator", affiliate: "Affiliate" };
const EVENT_LABEL = { waitlist: "Joined waitlist", signup: "Signed up", paid: "Upgraded (paid)", renewal: "Renewal", churn: "Cancelled" };
const money = (cents, cur = "usd") => (cents / 100).toLocaleString(undefined, { style: "currency", currency: (cur || "usd").toUpperCase() });

function CopyLink({ url }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" title="Copy link" onClick={async () => { try { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* blocked */ } }}
      className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg bg-cream-100 px-2 py-1 text-xs text-ink-600 transition-colors hover:bg-cream-200">
      <span className="truncate font-mono">{url.replace(/^https?:\/\//, "")}</span>
      {done ? <CheckIcon width="13" height="13" className="shrink-0 text-pine" /> : <CopyIcon width="13" height="13" className="shrink-0" />}
    </button>
  );
}

function NewPartner({ kinds, onCreated, onClose }) {
  const [f, setF] = useState({ name: "", email: "", kind: "creator", code: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const suggested = f.name.replace(/[^A-Za-z0-9]+/g, "").toUpperCase().slice(0, 16);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const { partners } = await authApi.admin.createPartner({ ...f, code: f.code.trim() || suggested });
      onCreated(partners);
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card mb-5 grid animate-fade-up gap-4 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div><h3 className="font-display text-lg font-bold">New partner</h3><p className="text-sm text-ink-500">They get a link like rindrow.com/?ref=CODE. Everything their link brings in is recorded.</p></div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 cursor-pointer place-items-center rounded-full text-ink-400 hover:bg-cream-100 hover:text-ink"><XIcon width="15" height="15" /></button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className="label">Name</span><input className="input py-2.5" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Amara Okafor" /></label>
        <label><span className="label">Email (optional)</span><input className="input py-2.5" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="For payouts; blocks self-referral" /></label>
        <label><span className="label">Type</span>
          <select className="input py-2.5" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k] || k}</option>)}</select></label>
        <label><span className="label">Code</span><input className="input py-2.5 font-mono uppercase" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/[^A-Za-z0-9_-]/g, "") })} placeholder={suggested || "AMARA"} maxLength={40} /></label>
      </div>
      <label><span className="label">Agreed terms and notes (optional)</span>
        <textarea className="input py-2.5" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. 20% of first 12 months, or 500 credits per paid sign-up" /></label>
      {err && <p className="text-sm text-magenta">{err}</p>}
      <div><button className="btn-primary px-5 py-2.5 text-sm" disabled={busy || !f.name.trim()}>{busy && <Spinner width="16" height="16" />} Create partner</button></div>
    </form>
  );
}

function PartnerRow({ p, baseUrl, onChange }) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState(null);
  const [notes, setNotes] = useState(p.notes);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const s = p.stats;
  const link = `${baseUrl.replace(/\/$/, "")}/?ref=${p.code}`;
  useEffect(() => { if (open && !events) authApi.admin.partnerEvents(p.id).then((d) => setEvents(d.events)).catch((e) => setErr(e.message)); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = async (body) => {
    setBusy(true);
    setErr(null);
    try { onChange((await authApi.admin.updatePartner(p.id, body)).partners); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const conv = s.signups ? Math.round((s.paidUsers / s.signups) * 100) : 0;
  return (
    <li className={`card overflow-hidden transition-shadow hover:shadow-lift ${p.status === "paused" ? "opacity-70" : ""}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="grid w-full cursor-pointer gap-4 p-5 text-left lg:grid-cols-[minmax(0,1.3fr)_repeat(5,minmax(0,0.6fr))] lg:items-center">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">{p.name}
            <span className="rounded-full bg-cream-100 px-2 py-0.5 text-[11px] font-bold text-ink-500">{KIND_LABEL[p.kind] || p.kind}</span>
            {p.status === "paused" && <span className="rounded-full bg-magenta-100 px-2 py-0.5 text-[11px] font-bold text-magenta">Paused</span>}</p>
          <p className="mt-0.5 font-mono text-xs text-ink-400">{p.code}{p.email ? ` · ${p.email}` : ""}</p>
        </div>
        {[["Visits", s.visits], ["Waitlist", s.waitlist], ["Sign-ups", s.signups], ["Paid", `${s.paidUsers}${s.signups ? ` (${conv}%)` : ""}`], ["Revenue", money(s.revenueCents)]].map(([k, v]) => (
          <div key={k}><p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">{k}</p><p className="font-display text-lg font-bold tabular-nums text-ink">{v}</p></div>
        ))}
      </button>
      {open && (
        <div className="grid gap-5 border-t border-line bg-cream-50/60 p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0">
            <p className="label">Referred people</p>
            {!events ? <div className="py-6 text-clay"><Spinner width="20" height="20" /></div> : !events.length ? (
              <p className="text-sm text-ink-500">Nothing yet. Share the link to start.</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
                {events.map((e, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate"><b className="font-semibold text-ink">{EVENT_LABEL[e.kind] || e.kind}</b> <span className="text-ink-500">{e.email || ""}</span></span>
                    <span className="flex items-center gap-3 text-xs text-ink-400">
                      {e.amountCents != null && <b className="tabular-nums text-pine">{money(e.amountCents, e.currency)}</b>}
                      {e.currentPlan && <span>now {e.currentPlan}</span>}
                      <span>{timeAgo(e.at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid content-start gap-3">
            <div><p className="label">Their link</p><CopyLink url={link} /><p className="mt-1 text-xs text-ink-400">Also works on any page, e.g. /waitlist?ref={p.code}</p></div>
            <label><span className="label">Agreed terms and notes</span>
              <textarea className="input py-2 text-sm" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What you agreed to pay them" /></label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-primary px-4 py-2 text-xs" disabled={busy || notes === p.notes} onClick={() => patch({ notes })}>Save notes</button>
              {p.status === "active" ? (
                <ConfirmAction title={`Pause ${p.name}?`} body="Their link stops collecting new referrals. Everything recorded so far stays." confirmLabel="Pause" disabled={busy}
                  onConfirm={() => patch({ status: "paused" })} buttonClass="btn-ghost px-4 py-2 text-xs">Pause</ConfirmAction>
              ) : (
                <button type="button" className="btn-ghost px-4 py-2 text-xs" disabled={busy} onClick={() => patch({ status: "active" })}>Reactivate</button>
              )}
            </div>
            {err && <p className="text-sm text-magenta">{err}</p>}
            <p className="text-xs text-ink-400">Added {timeAgo(p.createdAt)}{s.lastAt ? ` · last activity ${timeAgo(s.lastAt)}` : ""}{s.churned ? ` · ${s.churned} cancelled` : ""}</p>
          </div>
        </div>
      )}
    </li>
  );
}

export default function AdminPartners() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => { authApi.admin.partners().then(setData).catch((e) => setError(e.message)); }, []);
  if (error) return <p className="text-magenta">{error}</p>;
  if (!data) return <div className="grid place-items-center py-20 text-clay"><Spinner width="26" height="26" /></div>;
  const totals = data.partners.reduce((t, p) => ({ signups: t.signups + p.stats.signups, paid: t.paid + p.stats.paidUsers, cents: t.cents + p.stats.revenueCents }), { signups: 0, paid: 0, cents: 0 });
  const setPartners = (partners) => setData((d) => ({ ...d, partners }));
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">Partners</h2>
          <p className="text-sm text-ink-500">Creators, promoters and collaborators with their own referral links. {data.partners.length} partner{data.partners.length === 1 ? "" : "s"} · {totals.signups} sign-ups · {totals.paid} paid · {money(totals.cents)} revenue</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/api/admin/referrals.csv" className="btn-ghost px-4 py-2.5 text-sm"><DownloadIcon width="15" height="15" /> Export for payouts</a>
          {!adding && <button type="button" onClick={() => setAdding(true)} className="btn-primary px-4 py-2.5 text-sm"><PlusIcon width="15" height="15" /> New partner</button>}
        </div>
      </div>
      <div className="mb-5 flex items-start gap-3 rounded-2xl border border-clay/20 bg-clay-100/40 p-4 text-sm text-ink-600">
        <InfoIcon width="17" height="17" className="mt-0.5 shrink-0 text-clay" />
        <p><b className="text-ink">Rewards aren't automatic yet.</b> Every visit, waitlist join, sign-up, paid upgrade and renewal is recorded with amounts, so you can pay partners exactly once terms are set. Note each partner's agreed terms below; the export lists every event for payouts.</p>
      </div>
      {adding && <NewPartner kinds={data.kinds} onClose={() => setAdding(false)} onCreated={(partners) => { setPartners(partners); setAdding(false); }} />}
      {!data.partners.length ? (
        <div className="card flex flex-col items-center px-6 py-12 text-center">
          <p className="font-semibold">No partners yet</p>
          <p className="mt-1 max-w-sm text-sm text-ink-500">Add your first creator or promoter to give them a link and start tracking what it brings in.</p>
        </div>
      ) : (
        <ul className="grid gap-3">{data.partners.map((p) => <PartnerRow key={p.id} p={p} baseUrl={data.baseUrl} onChange={setPartners} />)}</ul>
      )}
    </div>
  );
}
