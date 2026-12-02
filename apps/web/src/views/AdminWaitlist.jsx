import { useEffect, useState } from "react";
import ConfirmAction from "../components/ConfirmAction.jsx";
import { authApi } from "../auth.js";
import { ArrowRight, Spinner } from "../components/Icons.jsx";

const STATUSES = ["waiting", "contacted", "invited", "converted", "unsubscribed"];
const STATUS_STYLE = {
  waiting: "bg-cream-100 text-ink-600", contacted: "bg-[#e9e7ff] text-[#4c32a8]",
  invited: "bg-[#e3f3ed] text-[#176b4d]", converted: "bg-pine-100 text-pine-700", unsubscribed: "bg-ink-100 text-ink-500",
};
const date = (ms) => ms ? new Date(Number(ms)).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—";

function LeadCard({ entry, onReplace, onRemove }) {
  const [status, setStatus] = useState(entry.status || "waiting");
  const [notes, setNotes] = useState(entry.notes || "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { setStatus(entry.status || "waiting"); setNotes(entry.notes || ""); }, [entry]);

  async function save(patch) {
    setBusy(true); setMessage("");
    try {
      const { entry: saved } = await authApi.admin.updateWaitlist(entry.id, { status, notes, ...patch });
      setStatus(saved.status); setNotes(saved.notes || ""); onReplace(saved);
      setMessage("Saved"); setTimeout(() => setMessage(""), 1800);
    } catch (err) { setMessage(err.message); }
    finally { setBusy(false); }
  }

  function remove() {
    setBusy(true);
    authApi.admin.deleteWaitlist(entry.id).then(() => onRemove(entry.id)).catch((err) => setMessage(err.message)).finally(() => setBusy(false));
  }

  const mailto = `mailto:${encodeURIComponent(entry.email)}?subject=${encodeURIComponent("RinDrow early access")}`;
  return (
    <article className="rounded-2xl border border-line bg-paper p-4 sm:p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="max-w-full truncate font-display text-base font-bold">{entry.name || entry.email.split("@")[0]}</h3>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${STATUS_STYLE[status] || STATUS_STYLE.waiting}`}>{status}</span>
            {entry.user_id && <span className="rounded-full bg-pine-100 px-2.5 py-1 text-[10px] font-bold text-pine-700">Account linked</span>}
          </div>
          <a className="mt-1 block w-fit break-all text-sm font-semibold text-clay-600 hover:underline" href={mailto}>{entry.email}</a>
          <p className="mt-2 text-xs text-ink-400">Joined {date(entry.created_at)}{entry.last_contacted_at ? ` · Last contacted ${date(entry.last_contacted_at)}` : " · Not contacted yet"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a className="btn-ghost px-3 py-2 text-xs" href={mailto} aria-label={`Draft an email to ${entry.email}`}>Email <ArrowRight width="14" height="14" /></a>
          <button className="btn-ghost px-3 py-2 text-xs" type="button" disabled={busy} onClick={() => save({ status: "contacted" })}>Mark contacted</button>
          <ConfirmAction title="Remove from the waitlist?" body={`${entry.email} is removed permanently.`} confirmLabel="Remove" busy={busy} onConfirm={remove}
            buttonClass="rounded-full border border-magenta/20 px-3 py-2 text-xs font-semibold text-magenta transition hover:bg-magenta-100 disabled:opacity-50">Remove</ConfirmAction>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[190px_1fr_auto] sm:items-end">
        <label className="block"><span className="label">Status</span><select className="input py-2.5 capitalize" value={status} disabled={busy} onChange={(e) => { setStatus(e.target.value); save({ status: e.target.value }); }}>
          {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
        </select></label>
        <label className="block"><span className="label">Internal note</span><input className="input py-2.5" value={notes} maxLength={2000} placeholder="Add a follow-up note for the team" onChange={(e) => setNotes(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save({}); } }} /></label>
        <button className="btn-primary px-4 py-2.5 text-sm" type="button" disabled={busy} onClick={() => save({})}>{busy ? "Saving…" : "Save"}</button>
      </div>
      {message && <p role="status" className={`mt-2 text-xs ${message === "Saved" ? "text-pine" : "text-magenta"}`}>{message}</p>}
    </article>
  );
}

export default function AdminWaitlist() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => authApi.admin.waitlist({ q: query, status, page })
      .then((result) => { if (alive) { setData(result); setError(""); } })
      .catch((err) => { if (alive) setError(err.message); }), 220);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, status, page, revision]);

  const updateEntry = () => setRevision((n) => n + 1);
  const removeEntry = () => setRevision((n) => n + 1);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><h2 className="font-display text-2xl font-extrabold">Launch waitlist</h2><p className="mt-1 text-sm text-ink-500">Review sign-ups, draft individual emails, record follow-ups and manage consent.</p></div>
        <a className="btn-primary w-fit px-4 py-2.5 text-sm" href="/api/admin/waitlist.csv">Export active emails (CSV)</a>
      </div>
      {data && <div className="grid grid-cols-3 gap-3"><div className="card p-4"><p className="text-xs font-bold uppercase text-ink-400">All entries</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{data.counts.total.toLocaleString()}</p></div><div className="card p-4"><p className="text-xs font-bold uppercase text-ink-400">Active opt-ins</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{data.counts.active.toLocaleString()}</p></div><div className="card p-4"><p className="text-xs font-bold uppercase text-ink-400">Accounts linked</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{data.counts.linked.toLocaleString()}</p></div></div>}
      <div className="flex flex-col gap-3 sm:flex-row"><input className="input sm:max-w-sm" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Search name or email" aria-label="Search waitlist" /><select className="input sm:max-w-[220px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by waitlist status"><option value="all">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}</select><span className="self-center text-sm text-ink-400">{data ? `${data.total.toLocaleString()} result${data.total === 1 ? "" : "s"}` : "Loading…"}</span></div>
      {error && <p role="alert" className="rounded-xl border border-magenta/30 bg-magenta-100 p-3 text-sm text-magenta">{error}</p>}
      {!data && !error ? <div className="grid place-items-center py-16 text-clay"><Spinner width="28" height="28" /></div> : data?.entries.length ? <div className="space-y-3">{data.entries.map((entry) => <LeadCard key={entry.id} entry={entry} onReplace={updateEntry} onRemove={removeEntry} />)}</div> : <div className="card p-10 text-center text-sm text-ink-400">No waitlist entries match this filter.</div>}
      {data && pages > 1 && <div className="flex items-center justify-end gap-3 text-sm"><button className="btn-ghost px-3 py-2" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button><span className="text-ink-500">Page {page} of {pages}</span><button className="btn-ghost px-3 py-2" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button></div>}
      <p className="text-xs text-ink-400">Email opens a draft in your mail app; it does not send automatically. Unsubscribed entries are excluded from CSV exports. Use Remove to permanently delete a record.</p>
    </div>
  );
}
