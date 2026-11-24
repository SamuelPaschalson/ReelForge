import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { useUI } from "../ui/UIProvider.jsx";
import { ChevronDown } from "./Icons.jsx";

const PLAN_LABEL = { free: "Free", creator: "Creator", pro: "Pro" };

export default function AccountMenu() {
  const { user, logout } = useAuth();
  const { openAuth, openPlans, openBrand, openConnections } = useUI();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  if (!user) return <button onClick={openAuth} className="btn-ghost">Sign in</button>;

  const initial = (user.name || user.email || "?").trim()[0].toUpperCase();
  const go = (fn) => { setOpen(false); fn(); };

  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-2 rounded-full border border-white/60 bg-paper/70 py-1 pl-1 pr-2.5 shadow-soft backdrop-blur transition hover:shadow-lift">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-xs font-semibold text-cream-50">{initial}</span>
        <ChevronDown width="16" height="16" className="text-ink-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="glass absolute right-0 z-50 mt-2 w-60 overflow-hidden animate-fade-up">
            <div className="border-b border-line/60 px-4 py-3">
              <p className="truncate text-sm font-medium text-ink">{user.name || "Account"}</p>
              <p className="truncate text-xs text-ink-400">{user.email}</p>
              <div className="mt-2 flex items-center gap-2">
                <span className="rounded-full bg-clay-100 px-2 py-0.5 text-[11px] font-semibold text-clay-600">{PLAN_LABEL[user.plan]} plan</span>
                {user.role !== "user" && <span className="rounded-full bg-pine-100 px-2 py-0.5 text-[11px] font-semibold text-pine">{user.role}</span>}
              </div>
            </div>
            <nav className="py-1.5 text-sm">
              <Item onClick={() => go(() => navigate("/workspace"))}>Go to workspace</Item>
              <Item onClick={() => go(openBrand)}>Brand kits</Item>
              <Item onClick={() => go(openConnections)}>Connected accounts</Item>
              <Item onClick={() => go(() => navigate("/billing"))}>Billing &amp; plan</Item>
              <div className="my-1.5 h-px bg-line/60" />
              <Item onClick={() => go(logout)} danger>Log out</Item>
            </nav>
          </div>
        </>
      )}
    </div>
  );
}

function Item({ children, onClick, danger }) {
  return (
    <button onClick={onClick} className={`block w-full px-4 py-2 text-left transition hover:bg-white/50 ${danger ? "text-clay-600" : "text-ink-600"}`}>
      {children}
    </button>
  );
}
