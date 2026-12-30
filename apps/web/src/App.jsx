import { useEffect, useState } from "react";
import Logo from "./components/Logo.jsx";
import LandingView from "./views/LandingView.jsx";
import ProjectView from "./views/ProjectView.jsx";
import ProjectsView from "./views/ProjectsView.jsx";
import NewProjectView from "./views/NewProjectView.jsx";
import AppShell from "./components/AppShell.jsx";
import AccountsView from "./views/AccountsView.jsx";
import ExplainersView from "./views/ExplainersView.jsx";
import InviteView from "./views/InviteView.jsx";
import HumanCheck from "./components/HumanCheck.jsx";
import PublishingView from "./views/PublishingView.jsx";
import AutopilotView from "./views/AutopilotView.jsx";
import SeriesView from "./views/SeriesView.jsx";
import ResultsView from "./views/ResultsView.jsx";
import RemakeView from "./views/RemakeView.jsx";
import TrendsView from "./views/TrendsView.jsx";
import AuthView from "./views/AuthView.jsx";
import SettingsView from "./views/SettingsView.jsx";
import AdminView from "./views/AdminView.jsx";
import AdminLoginView from "./views/AdminLoginView.jsx";
import NotFoundView from "./views/NotFoundView.jsx";
import LegalView from "./views/LegalView.jsx";
import BrandKitView from "./views/BrandKitView.jsx";
import AnalyticsView from "./views/AnalyticsView.jsx";
import BillingView from "./views/BillingView.jsx";
import DesktopWelcome from "./views/DesktopWelcome.jsx";
import DesktopAuthorizeView from "./views/DesktopAuthorizeView.jsx";
import UserMenu from "./components/UserMenu.jsx";
import AuthModal from "./components/AuthModal.jsx";
import ScrollToTop from "./components/ScrollToTop.jsx";
import CookieConsent, { openCookieSettings } from "./components/CookieConsent.jsx";
import { ArrowRight, Spinner } from "./components/Icons.jsx";
import { refreshAuth, useAuth } from "./auth.js";
import { useLiveEvents } from "./api.js";
import { useUsageAnalytics } from "./productAnalytics.js";
import { navigate } from "./router.js";
import LaunchWaitlist from "./components/landing/LaunchWaitlist.jsx";

// Tiny hash router: refresh-safe, shareable URLs, no dependency.
//   #/              landing (public)
//   #/login #/signup
//   #/projects      library            (signed in)
//   #/p/<id>        project, live      (signed in)
//   #/publishing    publish queue      (signed in)
//   #/accounts      connected channels (signed in)
//   #/settings      account settings   (signed in)
//   #/<ADMIN_PATH>  admin login + portal (secret path from apps/api/.env)

// Public pages also live at real paths (/privacy, /terms) for search engines.
const PATH_ROUTES = new Set(["/privacy", "/terms", "/waitlist"]);
const IS_DESKTOP = import.meta.env.VITE_DESKTOP_APP === "1";
function parseHash() {
  const plain = window.location.pathname.replace(/\.html$/, "").replace(/\/+$/, "");
  const raw = window.location.hash.replace(/^#/, "") || (PATH_ROUTES.has(plain) ? plain : "/");
  const [pathPart, query = ""] = raw.split("?");
  return { path: pathPart || "/", params: new URLSearchParams(query) };
}

function useRoute() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => {
      setRoute(parseHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

const MARKETING_NAV = [
  ["How it works", "how"],
  ["Features", "features"],
  ["Industries", "industries"],
  ["Pricing", "pricing"],
  ["FAQ", "faq"],
];

const APP_NAV = [
  ["Projects", "/projects"],
  ["Publishing", "/publishing"],
  ["Autopilot", "/autopilot"],
  ["Series", "/series"],
  ["Results", "/results"],
  ["Trends", "/trends"],
  ["Remake a style", "/remake"],
  ["Channels", "/accounts"],
  ["Brand kit", "/brand"],
  ["Analytics", "/analytics"],
];

// Pages anyone can open. Guests can try RinDrow (create projects, watch
// them render, preview clips) before having an account.
const PUBLIC = new Set(["/", "/login", "/signup", "/privacy", "/terms", "/desktop-authorize"]);
const GUEST_OK = (p) => PUBLIC.has(p) || p === "/projects" || p === "/new" || /^\/p\/[A-Za-z0-9_-]{12}$/.test(p);
// Pages that need an account. Anything not listed anywhere is checked against
// the server's secret ADMIN_PATH (admin entrance) and otherwise is a 404.
const PROTECTED = new Set(["/invite", "/explainers", "/publishing", "/autopilot", "/series", "/results", "/trends", "/remake", "/accounts", "/settings", "/brand", "/analytics", "/billing"]);
const KNOWN = (p) => GUEST_OK(p) || PROTECTED.has(p);
// Signed-in app routes render inside the dashboard shell (sidebar + header).
const APP_ROUTE = (p) =>
  p === "/projects" || p === "/new" || /^\/p\/[A-Za-z0-9_-]{12}$/.test(p) ||
  ["/invite", "/explainers", "/publishing", "/autopilot", "/series", "/results", "/trends", "/remake", "/accounts", "/settings", "/brand", "/analytics", "/billing"].includes(p);

// Ask the server whether an unknown path is the admin entrance (cached).
const gateCache = new Map();
function useAdminGate(path) {
  const slug = path.replace(/^\//, "");
  const candidate = !KNOWN(path) && /^[A-Za-z0-9_-]{3,64}$/.test(slug) ? slug : null;
  const [state, setState] = useState(() => (candidate ? gateCache.get(candidate) ?? "checking" : "no"));
  useEffect(() => {
    if (!candidate) return setState("no");
    if (gateCache.has(candidate)) return setState(gateCache.get(candidate));
    setState("checking");
    let alive = true;
    fetch(`/api/admin-gate?path=${encodeURIComponent(candidate)}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? "yes" : "no"))
      .catch(() => "no")
      .then((v) => {
        gateCache.set(candidate, v);
        if (alive) setState(v);
      });
    return () => { alive = false; };
  }, [candidate]);
  return { isAdminEntrance: state === "yes", checking: state === "checking", slug: candidate };
}

function MenuIcon({ open }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
    </svg>
  );
}

export default function App() {
  const { path, params } = useRoute();
  const { user, loading, isAdmin, workspace } = useAuth();
  const adminHref = `#/${workspace?.adminPath || "admin"}`;
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // Partner links: ?ref=CODE on any page (before or after the #) remembers the
  // partner for 60 days, so a later waitlist join, sign-up or upgrade counts for them.
  useEffect(() => {
    const hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : "";
    const ref = new URLSearchParams(window.location.search).get("ref") || new URLSearchParams(hashQuery).get("ref");
    if (ref && /^[A-Za-z0-9_-]{3,40}$/.test(ref)) {
      fetch("/api/ref/visit", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ref }) }).catch(() => {});
    }
  }, []);

  // A 401 anywhere means the session ended (logout elsewhere, suspension, expiry).
  useEffect(() => {
    const on = async (e) => {
      if (e.detail !== 401) return;
      const u = await refreshAuth();
      const p = parseHash().path;
      if (!u && PROTECTED.has(p)) navigate(`/login?next=${encodeURIComponent(p)}`);
    };
    window.addEventListener("reelforge:unauthorized", on);
    return () => window.removeEventListener("reelforge:unauthorized", on);
  }, []);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  useEffect(() => setMenuOpen(false), [path]);

  useEffect(() => {
    if (!IS_DESKTOP) return undefined;
    return window.desktopApi?.onAuthChanged?.(() => refreshAuth());
  }, []);
  useEffect(() => {
    if (IS_DESKTOP && !loading && user && !APP_ROUTE(path)) navigate("/projects");
  }, [loading, user, path]);

  // Credits are spent when a job finishes: pull the fresh balance so the
  // sidebar / menu update without a manual reload.
  useLiveEvents({ project: (p) => { if (p?.status === "done" && user) refreshAuth(); } });

  const projectMatch = path.match(/^\/p\/([A-Za-z0-9_-]{12})$/);
  const onLanding = path === "/";
  const onAuth = path === "/login" || path === "/signup";
  const needsUser = PROTECTED.has(path);
  const gate = useAdminGate(path);
  useUsageAnalytics(gate.isAdminEntrance ? "/admin" : KNOWN(path) ? path : "/other");

  // Route guards.
  useEffect(() => {
    if (loading) return;
    if (needsUser && !user) navigate(`/login?next=${encodeURIComponent(path)}`);
  }, [loading, user, needsUser, path]);

  const scrollTo = (id) => {
    setMenuOpen(false);
    if (!onLanding) {
      navigate("/");
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }), 80);
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };
  const isActive = (to) => path === to || (to === "/projects" && !!projectMatch);
  // Guests start by trying it (upload on the landing page); the account comes later.
  const startFree = () => (onLanding || user ? scrollTo("start") : navigate("/signup"));

  let view;
  if (needsUser && (loading || !user)) {
    view = <div className="grid place-items-center py-40 text-clay"><Spinner width="30" height="30" /></div>;
  } else if (path === "/login") view = <AuthView key="login" mode="login" params={params} />;
  else if (path === "/signup") view = <AuthView key="signup" mode="signup" params={params} />;
  else if (projectMatch) view = <ProjectView key={projectMatch[1]} projectId={projectMatch[1]} />;
  else if (path === "/projects") view = <ProjectsView />;
  else if (path === "/new") view = <NewProjectView params={params} />;
  else if (path === "/publishing") view = <PublishingView />;
  else if (path === "/autopilot") view = <AutopilotView />;
  else if (path === "/series") view = <SeriesView />;
  else if (path === "/results") view = <ResultsView />;
  else if (path === "/remake") view = <RemakeView />;
  else if (path === "/trends") view = <TrendsView />;
  else if (path === "/accounts") view = <AccountsView params={params} />;
  else if (path === "/explainers") view = <ExplainersView />;
  else if (path === "/invite") view = <InviteView />;
  else if (path === "/settings") view = <SettingsView />;
  else if (path === "/brand") view = <BrandKitView />;
  else if (path === "/analytics") view = <AnalyticsView />;
  else if (path === "/billing") view = <BillingView params={params} />;
  else if (path === "/desktop-authorize") view = <DesktopAuthorizeView params={params} />;
  else if (path === "/") view = <LandingView onCreated={(id) => navigate(`/p/${id}`)} />;
  else if (path === "/privacy" || path === "/terms") view = <LegalView key={path} doc={path.slice(1)} />;
  else if (path === "/waitlist") {
    // shareable link: /waitlist?ref=instagram (or /#/waitlist?ref=...) tags where sign-ups came from
    const ref = (params.get("ref") || new URLSearchParams(window.location.search).get("ref") || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
    view = <LaunchWaitlist page source={ref ? `link_${ref}` : "link"} />;
  }
  else if (gate.checking || (gate.isAdminEntrance && loading)) {
    view = <div className="grid place-items-center py-40 text-clay"><Spinner width="30" height="30" /></div>;
  } else if (gate.isAdminEntrance) {
    view = isAdmin ? <AdminView params={params} basePath={`/${gate.slug}`} /> : "admin-login";
  } else view = <NotFoundView path={path} />;

  if (IS_DESKTOP && loading) {
    return <main className="grid min-h-screen place-items-center bg-[#0b0720] text-white"><div className="text-center"><img src="/brand/logo-light.png" alt="RinDrow" className="mx-auto h-9 w-auto" /><p className="mt-5 text-sm text-white/65">Loading your workspace…</p></div></main>;
  }
  if (IS_DESKTOP && !user) return <DesktopWelcome />;
  if (IS_DESKTOP) {
    const desktopView = APP_ROUTE(path) ? view : <ProjectsView />;
    return <><AppShell path={APP_ROUTE(path) ? path : "/projects"}>{desktopView}</AppShell><ScrollToTop key={path} /></>;
  }

  if (view === "admin-login") {
    return <div className="min-h-screen"><AdminLoginView adminPath={gate.slug} /></div>;
  }

  // Signed-in app pages live inside the dashboard shell (persistent sidebar +
  // header). Guests fall through to the public marketing header/footer below.
  if (user && APP_ROUTE(path)) {
    return (
      <>
        <AppShell path={path}>{view}</AppShell>
        <ScrollToTop key={path} />
        <AuthModal />
        <CookieConsent />
        {!user && <HumanCheck siteKey={workspace?.turnstileSiteKey} />}
      </>
    );
  }

  const dark = onLanding;
  const headerCls = dark
    ? `border-white/10 ${scrolled || menuOpen ? "bg-night/85" : "bg-night/40"}`
    : `border-line ${scrolled || menuOpen ? "bg-cream-50/90 shadow-soft" : "bg-cream-50/70"}`;

  if (onAuth) {
    return (
      <div className="min-h-screen">
        <header className="absolute inset-x-0 top-0 z-40 lg:hidden">
          <div className="wrap flex h-16 items-center"><Logo size={28} onClick={() => navigate("/")} /></div>
        </header>
        <main className="pt-16 lg:pt-0">{view}</main>
        <CookieConsent />
        {!user && <HumanCheck siteKey={workspace?.turnstileSiteKey} />}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className={`sticky top-0 z-40 border-b backdrop-blur-xl transition-colors duration-300 ${headerCls}`}>
        <div className="wrap-nav flex h-16 items-center justify-between gap-4">
          <Logo light={dark} size={30} onClick={() => (onLanding ? window.scrollTo({ top: 0, behavior: "smooth" }) : navigate(user ? "/projects" : "/"))} />

          <nav className="hidden items-center gap-1 lg:flex">
            {onLanding
              ? MARKETING_NAV.map(([label, id]) => (
                  <button key={id} data-analytics={`nav_${id}`} onClick={() => scrollTo(id)} className="nav-link-dark">{label}</button>
                ))
              : !user ? (
                  <a href="#/projects" className={`nav-link ${isActive("/projects") ? "nav-link-on" : ""}`}>My projects</a>
                ) : APP_NAV.map(([label, to]) => (
                  <a key={to} href={`#${to}`} className={`nav-link ${isActive(to) ? "nav-link-on" : ""}`}>{label}</a>
                ))}
            {!onLanding && user && isAdmin && (
              <a href={adminHref} className={`nav-link ${gate.isAdminEntrance ? "nav-link-on" : ""}`}>Admin</a>
            )}
          </nav>

          <div className="flex items-center gap-2">
            {loading ? null : user ? (
              <>
                {onLanding ? (
                  <a href="#/projects" className="nav-link-dark hidden sm:inline-flex">Dashboard</a>
                ) : (
                  <a href="#/new" className="btn-primary hidden px-5 py-2.5 text-sm sm:inline-flex">+ New project</a>
                )}
                <UserMenu user={user} dark={dark} />
              </>
            ) : (
              <>
                <a data-analytics="nav_login" href="#/login" className={`${dark ? "nav-link-dark" : "nav-link"} hidden sm:inline-flex`}>Log in</a>
                <button data-analytics="nav_start_free" onClick={startFree} className="btn-accent hidden px-5 py-2.5 text-sm sm:inline-flex">
                  {onLanding ? "Start free" : "Create free account"} <ArrowRight width="16" height="16" />
                </button>
              </>
            )}
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className={`grid h-10 w-10 place-items-center rounded-full lg:hidden ${dark ? "text-cream-50 hover:bg-white/10" : "text-ink hover:bg-cream-100"}`}
              aria-label="Menu"
              aria-expanded={menuOpen}
            >
              <MenuIcon open={menuOpen} />
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className={`border-t lg:hidden ${dark ? "border-white/10" : "border-line"}`}>
            <nav className="wrap-nav grid animate-fade-up gap-1 py-4">
              {onLanding
                ? MARKETING_NAV.map(([label, id]) => (
                    <button key={id} data-analytics={`nav_${id}`} onClick={() => scrollTo(id)} className="rounded-xl px-3 py-3 text-left text-base font-semibold text-cream-100/85 hover:bg-white/5">{label}</button>
                  ))
                : user && [...APP_NAV, ["Plan & billing", "/billing"], ...(isAdmin ? [["Admin", adminHref.slice(1)]] : []), ["Settings", "/settings"]].map(([label, to]) => (
                    <a key={to} href={`#${to}`} className={`rounded-xl px-3 py-3 text-base font-semibold ${isActive(to) ? "bg-clay-100 text-clay-600" : "text-ink-600 hover:bg-cream-100"}`}>{label}</a>
                  ))}
              {!user && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <a data-analytics="nav_login" href="#/login" className={dark ? "btn-light py-3 text-sm" : "btn-ghost py-3 text-sm"}>Log in</a>
                  <a data-analytics="nav_start_free" href="#/signup" className="btn-accent py-3 text-sm">Start free</a>
                </div>
              )}
              {user && onLanding && <a href="#/projects" className="btn-accent mt-2 py-3 text-sm">Go to dashboard</a>}
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">{view}</main>

      {!onLanding && (
        <footer className="border-t border-line bg-paper/60">
          <div className="wrap flex flex-col items-center justify-between gap-3 py-6 text-sm text-ink-400 sm:flex-row">
            <Logo size={24} onClick={() => navigate("/")} />
            <p className="text-center">© {new Date().getFullYear()} RinDrow. All rights reserved.</p>
            <nav aria-label="Legal" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 font-semibold text-ink-500">
              <a href="/privacy" className="underline-offset-4 hover:text-ink hover:underline">Privacy</a>
              <a href="/terms" className="underline-offset-4 hover:text-ink hover:underline">Terms</a>
              <button type="button" onClick={openCookieSettings} className="underline-offset-4 hover:text-ink hover:underline">Cookie settings</button>
            </nav>
          </div>
        </footer>
      )}
      <ScrollToTop key={path} />
      <AuthModal />
      <CookieConsent />
        {!user && <HumanCheck siteKey={workspace?.turnstileSiteKey} />}
    </div>
  );
}
