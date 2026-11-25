import { useEffect, useState } from "react";
import Logo from "./Logo.jsx";
import { Avatar, ROLE_LABEL } from "./UserMenu.jsx";
import { PlusIcon, FilmIcon, ShareIcon, LinkIcon, LayersIcon, GaugeIcon, BoltIcon, UserIcon, ChevronDown } from "./Icons.jsx";
import { logout, useAuth } from "../auth.js";
import { navigate } from "../router.js";

// The signed-in app chrome: a collapsible left sidebar + a slim top header,
// with the active view in the main column. On small screens the sidebar is a
// slide-in drawer. Styling is kept flat (no heavy gradients) per the dashboard
// design direction.
const NAV = [
  ["Projects", "/projects", FilmIcon],
  ["Publishing", "/publishing", ShareIcon],
  ["Channels", "/accounts", LinkIcon],
  ["Brand kit", "/brand", LayersIcon],
  ["Analytics", "/analytics", GaugeIcon],
];

const TITLES = {
  "/projects": "Projects", "/new": "New project", "/publishing": "Publishing",
  "/accounts": "Channels", "/brand": "Brand kit", "/analytics": "Analytics",
  "/billing": "Plan & billing", "/settings": "Account settings",
};

function NavLink({ to, label, Icon, active, collapsed, onClick }) {
  return (
    <a
      href={`#${to}`}
      onClick={onClick}
      title={collapsed ? label : undefined}
      className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${collapsed ? "justify-center" : ""} ${
        active ? "bg-clay-100 text-clay-600" : "text-ink-600 hover:bg-cream-100 hover:text-ink"
      }`}
    >
      <Icon width="18" height="18" className={active ? "text-clay-600" : "text-ink-400 group-hover:text-ink-600"} />
      {!collapsed && label}
    </a>
  );
}

function SidebarBody({ path, user, isAdmin, workspace, collapsed, onNavigate }) {
  const isActive = (to) => path === to || (to === "/projects" && /^\/p\//.test(path));
  const adminPath = workspace?.adminPath || "admin";
  return (
    <div className="flex h-full flex-col gap-1 px-3 py-5">
      <div className={`pb-4 ${collapsed ? "flex justify-center" : "px-1.5"}`}>
        <Logo mark={collapsed} size={collapsed ? 30 : 28} onClick={() => { onNavigate?.(); navigate("/projects"); }} />
      </div>

      <nav className="grid gap-1">
        {NAV.map(([label, to, Icon]) => (
          <NavLink key={to} to={to} label={label} Icon={Icon} active={isActive(to)} collapsed={collapsed} onClick={onNavigate} />
        ))}
      </nav>

      <div className="my-3 h-px bg-line" />

      <nav className="grid gap-1">
        <NavLink to="/billing" label="Plan & billing" Icon={BoltIcon} active={isActive("/billing")} collapsed={collapsed} onClick={onNavigate} />
        <NavLink to="/settings" label="Account settings" Icon={UserIcon} active={isActive("/settings")} collapsed={collapsed} onClick={onNavigate} />
        {isAdmin && (
          <NavLink to={`/${adminPath}`} label="Admin portal" Icon={LayersIcon} active={path === `/${adminPath}`} collapsed={collapsed} onClick={onNavigate} />
        )}
      </nav>

      <div className="flex-1" />

      {user.plan === "free" && !collapsed && (
        <a href="#/billing" onClick={onNavigate}
          className="mb-3 block rounded-xl border border-clay/25 bg-clay-100/50 p-3 transition hover:bg-clay-100">
          <p className="text-xs font-bold uppercase tracking-wider text-clay-600">Upgrade</p>
          <p className="mt-1 text-sm font-medium leading-snug text-ink-600">More models, longer videos, no watermark.</p>
        </a>
      )}

      {collapsed ? (
        <button onClick={async () => { onNavigate?.(); await logout(); navigate("/"); }} title="Log out"
          className="mx-auto grid h-10 w-10 place-items-center rounded-xl text-ink-400 hover:bg-cream-100 hover:text-ink">
          <Avatar name={user.name} size={30} />
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-cream-50 p-2.5">
          <Avatar name={user.name} size={38} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
            <p className="truncate text-xs text-ink-400">{user.planLabel} · {user.credits?.toLocaleString?.() ?? user.credits} credits</p>
          </div>
          <button onClick={async () => { onNavigate?.(); await logout(); navigate("/"); }} title="Log out" aria-label="Log out"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-400 transition hover:bg-magenta-100 hover:text-magenta">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></svg>
          </button>
        </div>
      )}
    </div>
  );
}

export default function AppShell({ path, children }) {
  const { user, isAdmin, workspace } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(() => (typeof localStorage !== "undefined" && localStorage.getItem("rf_sidebar_collapsed") === "1"));

  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!user) return children;

  const toggleCollapsed = () => setCollapsed((v) => {
    const next = !v;
    try { localStorage.setItem("rf_sidebar_collapsed", next ? "1" : "0"); } catch { /* ignore */ }
    return next;
  });

  const title = TITLES[path] || (/^\/p\//.test(path) ? "Project" : "");
  const w = collapsed ? "lg:w-20" : "lg:w-72";
  const pad = collapsed ? "lg:pl-20" : "lg:pl-72";

  return (
    <div className={`min-h-screen bg-cream ${pad}`}>
      {/* Fixed sidebar (desktop) */}
      <aside className={`fixed inset-y-0 left-0 z-40 hidden border-r border-line bg-paper lg:block ${w}`}>
        <SidebarBody path={path} user={user} isAdmin={isAdmin} workspace={workspace} collapsed={collapsed} />
        <button
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
          title={collapsed ? "Expand" : "Collapse"}
          className="absolute -right-3 top-20 hidden h-6 w-6 place-items-center rounded-full border border-line bg-paper text-ink-500 shadow-soft hover:text-clay lg:grid"
        >
          <ChevronDown width="15" height="15" className={collapsed ? "-rotate-90" : "rotate-90"} />
        </button>
      </aside>

      {/* Drawer (mobile) */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-night/50" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-in border-r border-line bg-paper shadow-lift">
            <SidebarBody path={path} user={user} isAdmin={isAdmin} workspace={workspace} collapsed={false} onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-line bg-cream-50/90 backdrop-blur">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
          <button onClick={() => setDrawer(true)} className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-cream-100 lg:hidden" aria-label="Open menu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <Logo size={26} onClick={() => navigate("/projects")} className="lg:hidden" />
          <h1 className="hidden font-display text-lg font-bold tracking-tight text-ink lg:block">{title}</h1>
          <div className="flex-1" />
          <span className="hidden items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm font-semibold text-ink-600 sm:inline-flex">
            <BoltIcon width="14" height="14" className="text-honey" /> {user.credits?.toLocaleString?.() ?? user.credits}
          </span>
          <a href="#/new" className="btn-primary px-4 py-2 text-sm"><PlusIcon width="15" height="15" /> <span className="hidden sm:inline">New project</span></a>
        </div>
      </header>

      <main className="min-h-[calc(100vh-4rem)]">{children}</main>
    </div>
  );
}
