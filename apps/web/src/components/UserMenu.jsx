import { useEffect, useRef, useState } from "react";
import { logout, useAuth } from "../auth.js";
import { navigate } from "../router.js";

// A steady, flat colour per person (same name, same colour).
const AVATAR_COLORS = ["#6C47FF", "#0F766E", "#C2410C", "#1D4ED8", "#BE185D", "#15803D", "#7C3AED", "#0B0720"];
export function avatarColor(name = "") {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function Avatar({ name = "", size = 36, className = "" }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-full font-display font-bold text-white ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.38, backgroundColor: avatarColor(name) }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export const ROLE_LABEL = { superadmin: "Super admin", staff: "Staff", user: "Member" };

export default function UserMenu({ user, dark = false }) {
  const [open, setOpen] = useState(false);
  const { workspace } = useAuth();
  const credits = Number(window.desktopApi?.isDesktop ? user.desktopCredits : user.credits) || 0;
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const isStaff = user.role === "superadmin" || user.role === "staff";
  const go = (to) => {
    setOpen(false);
    navigate(to);
  };
  const item = "flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-ink-600 transition hover:bg-cream-100 hover:text-ink";

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex items-center gap-2 rounded-full p-1 pr-2 transition ${dark ? "hover:bg-white/10" : "hover:bg-cream-100"}`}
      >
        <Avatar name={user.name} size={34} />
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`transition ${open ? "rotate-180" : ""} ${dark ? "text-cream-100/70" : "text-ink-400"}`}><path d="m6 9 6 6 6-6" /></svg>
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-72 origin-top-right animate-pop-in rounded-2xl border border-line bg-paper p-2 shadow-lift">
          <div className="flex items-center gap-3 rounded-xl bg-cream-50 p-3">
            <Avatar name={user.name} size={42} />
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">{user.name}</p>
              <p className="truncate text-xs text-ink-400">{user.email}</p>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 px-1 text-center">
            <div className="rounded-xl border border-line px-2 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Plan</p>
              <p className="mt-0.5 text-sm font-bold text-clay-600">{user.planLabel}</p>
            </div>
            <div className="rounded-xl border border-line px-2 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">{window.desktopApi?.isDesktop ? "Desktop credits" : "Credits"}</p>
              <p className="mt-0.5 text-sm font-bold tabular-nums text-ink">{credits.toLocaleString()}</p>
            </div>
          </div>
          <div className="my-2 h-px bg-line" />
          <button role="menuitem" className={item} onClick={() => go("/projects")}>My projects</button>
          <button role="menuitem" className={item} onClick={() => go("/accounts")}>Connected channels</button>
          <button role="menuitem" className={item} onClick={() => go("/brand")}>Brand kit</button>
          <button role="menuitem" className={item} onClick={() => go("/analytics")}>Analytics</button>
          <button role="menuitem" className={item} onClick={() => go("/billing")}>
            Plan & billing {user.plan === "free" && <span className="rounded-full bg-magenta px-2 py-0.5 text-[10px] font-bold text-white">Upgrade</span>}
          </button>
          <button role="menuitem" className={item} onClick={() => go("/invite")}>Invite friends</button>
          <button role="menuitem" className={item} onClick={() => go("/settings")}>Account settings</button>
          {isStaff && (
            <button role="menuitem" className={item} onClick={() => go(`/${workspace?.adminPath || "admin"}`)}>
              Admin portal <span className="rounded-full bg-clay-100 px-2 py-0.5 text-[10px] font-bold text-clay-600">{ROLE_LABEL[user.role]}</span>
            </button>
          )}
          <div className="my-2 h-px bg-line" />
          <button role="menuitem" className={`${item} text-magenta hover:bg-magenta-100 hover:text-magenta`} onClick={async () => { setOpen(false); await logout(); navigate("/"); }}>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
