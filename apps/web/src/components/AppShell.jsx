import { useEffect, useRef, useState } from "react";
import Logo from "./Logo.jsx";
import { Avatar, ROLE_LABEL } from "./UserMenu.jsx";
import {
  PlayIcon,
  PlusIcon, FilmIcon, ShareIcon, LinkIcon, LayersIcon, GaugeIcon, BoltIcon, UserIcon, ArrowUpIcon, TargetIcon, CopyIcon, TrendIcon, CalendarIcon,
} from "./Icons.jsx";
import { logout, useAuth } from "../auth.js";
import { navigate } from "../router.js";

// The signed-in app chrome: a persistent left sidebar + a slim top header,
// with the active view rendered in the main column. On small screens the
// sidebar collapses into a slide-in drawer opened from the header.
const NAV = [
  ["Projects", "/projects", FilmIcon],
  ["Publishing", "/publishing", ShareIcon],
  ["Autopilot", "/autopilot", BoltIcon],
  ["Series", "/series", CalendarIcon],
  ["Results", "/results", TargetIcon],
  ["Trends", "/trends", TrendIcon],
  ["Remake a style", "/remake", CopyIcon],
  ["Channels", "/accounts", LinkIcon],
  ["Brand kit", "/brand", LayersIcon],
  ["Analytics", "/analytics", GaugeIcon],
];

// Human page titles for the header (falls back to the view's own heading).
const TITLES = {
  "/projects": "Projects",
  "/new": "New project",
  "/publishing": "Publishing",
  "/autopilot": "Autopilot",
  "/series": "Series",
  "/results": "Results",
  "/trends": "Trends",
  "/remake": "Remake a style",
  "/accounts": "Channels",
  "/brand": "Brand kit",
  "/analytics": "Analytics",
  "/explainers": "Explainers",
  "/invite": "Invite friends",
  "/billing": "Plan & billing",
  "/settings": "Account settings",
};

// Floating label shown next to an icon when the sidebar is collapsed.
function Tip({ children }) {
  return (
    <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs font-bold text-white opacity-0 shadow-lift transition group-hover:opacity-100">
      {children}
    </span>
  );
}

function NavLink({ to, label, Icon, active, onClick, compact }) {
  return (
    <a
      href={`#${to}`}
      onClick={onClick}
      aria-label={compact ? label : undefined}
      className={`group relative flex items-center rounded-xl text-sm font-semibold transition ${compact ? "h-11 justify-center" : "gap-3 px-3.5 py-2.5"} ${
        active ? "bg-clay-100 text-clay-600 shadow-soft" : "text-ink-600 hover:bg-cream-100 hover:text-ink"
      }`}
    >
      <Icon width={compact ? 21 : 19} height={compact ? 21 : 19} strokeWidth={2.2} className={active ? "text-clay-600" : "text-ink-600 group-hover:text-ink"} />
      {compact ? <Tip>{label}</Tip> : label}
    </a>
  );
}

// Credits included per plan each month (mirrors PLANS in apps/api/src/auth.js).
const PLAN_CREDITS = { free: 50, creator: 1000, pro: 2000 };

function AccountCard({ user, onNavigate }) {
  const desktop = !!window.desktopApi?.isDesktop;
  const total = desktop ? (user.plan === "creator" ? 6000 : user.plan === "pro" ? 3000 : 150) : (PLAN_CREDITS[user.plan] ?? 50);
  const credits = Number(desktop ? user.desktopCredits : user.credits) || 0;
  const pct = Math.max(0, Math.min(100, (credits / total) * 100));
  const low = pct < 20;
  return (
    <div className="rounded-2xl border border-line bg-white p-3">
      <div className="flex items-center gap-2.5">
        <Avatar name={user.name} size={34} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-ink">{user.name}</p>
          <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-ink-400">{user.planLabel} plan</p>
        </div>
        <button
          onClick={async () => { onNavigate?.(); await logout(); navigate("/"); }}
          title="Log out" aria-label="Log out"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-400 transition hover:bg-cream-100 hover:text-ink"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></svg>
        </button>
      </div>
      <div className="mt-3">
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-semibold text-ink-500">{desktop ? "Desktop credits" : "Credits"}</span>
          <span className="tabular-nums"><b className="text-ink">{credits.toLocaleString()}</b><span className="text-ink-400"> / {total.toLocaleString()}</span></span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-cream-200">
          <div className={`h-full rounded-full ${low ? "bg-magenta" : "bg-ink"}`} style={{ width: `${pct}%` }} />
        </div>
        {low && user.plan !== "free" && (
          <a href="#/billing" onClick={onNavigate} className="mt-2 inline-block text-xs font-bold text-clay-600 hover:underline">Top up credits</a>
        )}
      </div>
    </div>
  );
}

function SidebarBody({ path, user, isAdmin, workspace, onNavigate, compact = false, onToggle }) {
  const isActive = (to) => path === to || (to === "/projects" && /^\/p\//.test(path));
  const adminPath = workspace?.adminPath || "admin";
  return (
    <div className={`flex h-full flex-col gap-1 overflow-y-auto overscroll-contain py-5 [&>*]:shrink-0 ${compact ? "px-3" : "px-4"}`}>
      <div className={`flex items-center pb-4 ${compact ? "flex-col gap-3" : "justify-between px-1.5"}`}>
        {compact ? (
          <button type="button" onClick={() => navigate("/projects")} aria-label="RinDrow home" className="grid h-10 w-10 place-items-center">
            <img src="/brand/mark.png" alt="" className="h-8 w-8" draggable="false" />
          </button>
        ) : (
          <Logo size={30} onClick={() => { onNavigate?.(); navigate("/projects"); }} />
        )}
        {onToggle && (
          <button type="button" onClick={onToggle} aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} title={compact ? "Expand sidebar  [" : "Collapse sidebar  ["}
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-600 transition hover:bg-cream-100 hover:text-ink">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M9.5 4.5v15" />
              <path d={compact ? "m13.5 10 2 2-2 2" : "m15.5 10-2 2 2 2"} />
            </svg>
          </button>
        )}
      </div>

      <a
        href="#/new"
        onClick={onNavigate}
        aria-label="New project"
        className={`group relative btn-primary mb-3 ${compact ? "h-11 w-full px-0" : "w-full px-4 py-3 text-sm"}`}
      >
        <PlusIcon width={compact ? 20 : 17} height={compact ? 20 : 17} strokeWidth={2.6} /> {compact ? <Tip>New project</Tip> : "New project"}
      </a>

      <nav className="grid gap-1">
        {NAV.map(([label, to, Icon]) => (
          <NavLink key={to} to={to} label={label} Icon={Icon} active={isActive(to)} onClick={onNavigate} compact={compact} />
        ))}
        {workspace?.explainers && <NavLink to="/explainers" label="Explainers" Icon={PlayIcon} active={isActive("/explainers")} onClick={onNavigate} compact={compact} />}
      </nav>

      <div className="my-3 h-px bg-line" />

      <nav className="grid gap-1">
        <NavLink to="/billing" label="Plan & billing" Icon={BoltIcon} active={isActive("/billing")} onClick={onNavigate} compact={compact} />
        <NavLink to="/invite" label="Invite friends" Icon={ShareIcon} active={isActive("/invite")} onClick={onNavigate} compact={compact} />
        <NavLink to="/settings" label="Account settings" Icon={UserIcon} active={isActive("/settings")} onClick={onNavigate} compact={compact} />
        {isAdmin && compact && <NavLink to={`/${adminPath}`} label="Admin portal" Icon={LayersIcon} active={false} onClick={onNavigate} compact />}
        {isAdmin && !compact && (
          <a href={`#/${adminPath}`} onClick={onNavigate}
            className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-ink-600 transition hover:bg-cream-100 hover:text-ink">
            <span className="flex items-center gap-3"><LayersIcon width="19" height="19" strokeWidth={2.2} className="text-ink-600" /> Admin portal</span>
            <span className="rounded-full bg-clay-100 px-2 py-0.5 text-[10px] font-bold text-clay-600">{ROLE_LABEL[user.role]}</span>
          </a>
        )}
      </nav>

      <div className="flex-1" />

      {user.plan === "free" && !compact && (
        <div className="mb-3 rounded-2xl border border-clay/20 bg-clay-100/50 p-3.5">
          <p className="text-sm font-bold text-ink">Go further with Creator</p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-500">More credits, sharper captions{workspace?.freeWatermark ? ", no watermark" : ""} and longer videos.</p>
          <a href="#/billing" onClick={onNavigate} className="btn-primary mt-3 w-full py-2 text-xs">
            <ArrowUpIcon width="13" height="13" /> Upgrade
          </a>
        </div>
      )}

      {compact ? (
        <a href="#/settings" className="group relative mx-auto" aria-label="Account settings">
          <Avatar name={user.name} size={40} />
          <Tip>{user.name} · {(window.desktopApi?.isDesktop ? user.desktopCredits : user.credits)?.toLocaleString?.() ?? user.credits} credits</Tip>
        </a>
      ) : (
      <AccountCard user={user} onNavigate={onNavigate} />
      )}
    </div>
  );
}

export default function AppShell({ path, children }) {
  const { user, isAdmin, workspace } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [compact, setCompact] = useState(() => localStorage.getItem("rf_sidebar") === "compact");
  // The rail's width animates; its contents never squeeze mid-way. Expanding:
  // the panel opens first, then the full menu fades in. Collapsing: the menu
  // switches to icons at once, then the panel closes. Clipping is on only
  // while moving (the icon tooltips stick out past the rail otherwise).
  const [iconsOnly, setIconsOnly] = useState(compact);
  const [moving, setMoving] = useState(false);
  const timers = useRef([]);
  const toggle = () => setCompact((c) => {
    const next = !c;
    localStorage.setItem("rf_sidebar", next ? "compact" : "full");
    timers.current.forEach(clearTimeout);
    setMoving(true);
    if (next) setIconsOnly(true);
    timers.current = [
      ...(next ? [] : [setTimeout(() => setIconsOnly(false), 170)]),
      setTimeout(() => setMoving(false), 320),
    ];
    return next;
  });
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") setDrawer(false);
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) || e.target.isContentEditable;
      if (e.key === "[" && !typing && !e.ctrlKey && !e.metaKey) toggle(); // keyboard: [ toggles the sidebar
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!user) return children; // guests keep the public header/footer layout

  const title = TITLES[path] || (/^\/p\//.test(path) ? "Project" : "");

  return (
    <div className={`min-h-screen bg-cream transition-[padding] duration-300 ease-[cubic-bezier(.22,1,.36,1)] ${compact ? "lg:pl-[84px]" : "lg:pl-72"}`}>
      {/* Fixed sidebar (desktop), collapsible to an icon rail */}
      <aside className={`fixed inset-y-0 left-0 z-40 hidden border-r border-line bg-paper transition-[width] duration-300 ease-[cubic-bezier(.22,1,.36,1)] will-change-[width] lg:block ${compact ? "w-[84px]" : "w-72"} ${moving ? "overflow-hidden" : ""}`}>
        <div key={iconsOnly ? "rail" : "full"} className={`h-full ${iconsOnly ? "w-[84px]" : "w-72 rf-side-in"}`}>
          <SidebarBody path={path} user={user} isAdmin={isAdmin} workspace={workspace} compact={iconsOnly} onToggle={toggle} />
        </div>
      </aside>

      {/* Drawer (mobile) */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-night/50 backdrop-blur-sm" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-in border-r border-line bg-paper shadow-lift">
            <SidebarBody path={path} user={user} isAdmin={isAdmin} workspace={workspace} onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-line bg-cream-50/80 backdrop-blur-xl">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
          <button
            onClick={() => setDrawer(true)}
            className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-cream-100 lg:hidden"
            aria-label="Open menu"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <Logo size={26} onClick={() => navigate("/projects")} className="lg:hidden" />
          <h1 className="hidden font-display text-lg font-bold tracking-tight text-ink lg:block">{title}</h1>
          <div className="flex-1" />
          <a href="#/billing" title="Credits left" className="hidden items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm font-semibold text-ink-600 transition hover:bg-cream-100 sm:inline-flex">
            <BoltIcon width="14" height="14" className="text-honey" /> {(window.desktopApi?.isDesktop ? user.desktopCredits : user.credits)?.toLocaleString?.() ?? user.credits}
          </a>
          <a href="#/new" className="btn-primary px-4 py-2 text-sm"><PlusIcon width="15" height="15" /> <span className="hidden sm:inline">New project</span></a>
        </div>
      </header>

      <main className="min-h-[calc(100vh-4rem)]">{children}</main>
    </div>
  );
}
