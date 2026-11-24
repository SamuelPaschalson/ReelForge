import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { adminListUsers, adminUpdateUser } from "../api.js";
import { Spinner, ArrowLeft } from "../components/Icons.jsx";

const ROLES = ["user", "staff", "superadmin"];
const PLANS = ["free", "creator", "pro"];

function Select({ value, options, onChange, disabled }) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-lg border border-line bg-cream-50 px-2.5 py-1.5 text-sm text-ink capitalize transition focus:border-clay-300 focus:outline-none disabled:opacity-50"
    >
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

export default function AdminView({ onBack }) {
  const { user } = useAuth();
  const [users, setUsers] = useState(null);
  const [err, setErr] = useState(null);

  const superadmin = user?.role === "superadmin";

  useEffect(() => {
    adminListUsers().then(setUsers).catch((e) => setErr(e.message));
  }, []);

  async function update(id, field, value) {
    setErr(null);
    try {
      const updated = await adminUpdateUser(id, field, value);
      setUsers((us) => us.map((u) => (u.id === id ? updated : u)));
    } catch (e) {
      setErr(e.message);
    }
  }

  return (
    <div className="wrap max-w-5xl pb-24 pt-8">
      <button onClick={onBack} className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-ink-500 transition hover:text-clay">
        <ArrowLeft width="18" height="18" /> Back
      </button>
      <div className="mb-8">
        <h1 className="text-3xl font-semibold">User management</h1>
        <p className="mt-1 text-ink-500">
          {superadmin ? "Manage roles, plans and account status across all users." : "Staff access — manage plans and account status."}
        </p>
      </div>

      {err && <div className="mb-5 rounded-xl border border-clay/30 bg-clay-100 px-4 py-3 text-sm text-clay-600">{err}</div>}

      {users === null && !err && (
        <div className="grid place-items-center py-20 text-clay"><Spinner width="26" height="26" /></div>
      )}

      {users && (
        <div className="overflow-x-auto rounded-xl2 border border-line bg-paper shadow-soft">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wider text-ink-400">
              <tr>
                <th className="px-5 py-3 font-semibold">User</th>
                <th className="px-5 py-3 font-semibold">Role</th>
                <th className="px-5 py-3 font-semibold">Plan</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Projects</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === user?.id;
                return (
                  <tr key={u.id} className="border-b border-line/70 last:border-0">
                    <td className="px-5 py-3">
                      <p className="font-medium text-ink">{u.name || "—"} {self && <span className="text-xs text-ink-400">(you)</span>}</p>
                      <p className="text-xs text-ink-400">{u.email}</p>
                    </td>
                    <td className="px-5 py-3">
                      <Select value={u.role} options={ROLES} disabled={!superadmin || self} onChange={(v) => update(u.id, "role", v)} />
                    </td>
                    <td className="px-5 py-3">
                      <Select value={u.plan} options={PLANS} onChange={(v) => update(u.id, "plan", v)} />
                    </td>
                    <td className="px-5 py-3">
                      <button
                        disabled={self}
                        onClick={() => update(u.id, "status", u.status === "active" ? "suspended" : "active")}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${
                          u.status === "active" ? "bg-pine-100 text-pine hover:bg-pine-100/70" : "bg-clay-100 text-clay-600 hover:bg-clay-100/70"
                        }`}
                      >
                        {u.status === "active" ? "Active" : "Suspended"}
                      </button>
                    </td>
                    <td className="px-5 py-3 text-ink-500">{u.nProjects}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
