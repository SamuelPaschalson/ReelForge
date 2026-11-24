import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import Logo from "./Logo.jsx";
import {
  HomeIcon, GridIcon, SendIcon, WaveIcon, CropIcon, LinkIcon, FilmIcon,
  BoltIcon, ArrowRight, ChevronDown,
} from "./Icons.jsx";

const PLAN_LABEL = { free: "Free", creator: "Creator", pro: "Pro" };

export default function DashboardShell({ pathname, onNavigate, onUpgrade, onBrandKit, onConnections, onBilling, children }) {
  const { user, logout } = useAuth();
  const [menu, setMenu] = useState(false);

  const nav = [
    { path: "/workspace", label: "Home", Icon: HomeIcon },
    { path: "/projects", label: "Projects", Icon: GridIcon },
    { path: "/published", label: "Published", Icon: SendIcon },
    { path: "/assets", label: "Assets", Icon: FilmIcon },
    { path: "/analytics", label: "Analytics", Icon: WaveIcon },
    { label: "Brand kit", Icon: CropIcon, action: onBrandKit },
    { label: "Connections", Icon: LinkIcon, action: onConnections },
  ];

  const isActive = (p) => p && (pathname === p || pathname.startsWith(p + "/"));
  const current = nav.find((n) => isActive(n.path));
  const title = pathname.startsWith("/projects/") ? "Project" : pathname === "/billing" ? "Billing" : current?.label || "Home";
  const isFree = !user || user.plan === "free";
  const initial = (user?.name || user?.email || "?").trim()[0].toUpperCase();

  return (
    <div className="flex min-h-screen bg-cream">
      {/* Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-white/50 bg-paper/55 px-3 py-4 backdrop-blur-xl md:flex">
        <div className="px-2 pb-4"><Logo onClick={() => onNavigate("/workspace")} /></div>
        <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-white/60 bg-paper/60 px-3 py-2.5 backdrop-blur">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-pine text-sm font-semibold text-cream-50">{initial}</span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink">{user?.name || "Workspace"}</p>
            <p className="text-xs text-ink-400">{PLAN_LABEL[user?.plan] || "Free"} plan</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1">
          {nav.map(({ path, label, Icon, action }) => (
            <button
              key={label}
              onClick={() => (action ? action() : onNavigate(path))}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                isActive(path) ? "bg-clay-100/80 text-clay-600 shadow-soft" : "text-ink-600 hover:bg-white/50"
              }`}
            >
              <Icon width="19" height="19" /> {label}
            </button>
          ))}
        </nav>
        {isFree && (
          <button onClick={onUpgrade} className="mt-3 rounded-xl2 border border-clay/30 bg-clay-100/60 p-4 text-left backdrop-blur transition hover:border-clay/50">
            <p className="text-sm font-semibold text-ink">Unlock more</p>
            <p className="mt-0.5 text-xs text-ink-500">Faster models, auto-posting & more.</p>
            <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-clay-600">Upgrade plan <ArrowRight width="13" height="13" /></span>
          </button>
        )}
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/50 bg-cream/60 px-5 py-3 backdrop-blur-xl sm:px-8">
          <h1 className="font-display text-lg font-semibold">{title}</h1>
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/60 bg-paper/70 px-3 py-1.5 text-sm font-medium text-ink backdrop-blur">
              <BoltIcon width="15" height="15" className="text-honey" /> {user?.credits ?? 0}
            </span>
            {isFree && <button onClick={onUpgrade} className="btn-primary px-4 py-2 text-sm">Upgrade</button>}
            <div className="relative">
              <button onClick={() => setMenu((v) => !v)} className="flex items-center gap-1.5 rounded-full border border-white/60 bg-paper/70 py-1 pl-1 pr-2 shadow-soft backdrop-blur">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-xs font-semibold text-cream-50">{initial}</span>
                <ChevronDown width="15" height="15" className="text-ink-400" />
              </button>
              {menu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
                  <div className="glass absolute right-0 z-50 mt-2 w-52 overflow-hidden animate-fade-up">
                    <div className="border-b border-line/60 px-4 py-3">
                      <p className="truncate text-sm font-medium text-ink">{user?.name || "Account"}</p>
                      <p className="truncate text-xs text-ink-400">{user?.email}</p>
                    </div>
                    <button onClick={() => { setMenu(false); onBilling(); }} className="block w-full px-4 py-2 text-left text-sm text-ink-600 hover:bg-white/50">Billing &amp; plan</button>
                    <button onClick={() => { setMenu(false); logout(); }} className="block w-full px-4 py-2 text-left text-sm text-clay-600 hover:bg-white/50">Log out</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Mobile nav */}
        <div className="flex gap-1 overflow-x-auto border-b border-line/60 bg-paper/40 px-3 py-2 backdrop-blur md:hidden">
          {nav.map(({ path, label, action }) => (
            <button key={label} onClick={() => (action ? action() : onNavigate(path))}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${isActive(path) ? "bg-clay-100 text-clay-600" : "text-ink-500"}`}>
              {label}
            </button>
          ))}
        </div>

        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
