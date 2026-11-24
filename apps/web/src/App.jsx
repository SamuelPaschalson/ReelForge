import { useEffect, useState } from "react";
import Logo from "./components/Logo.jsx";
import LandingView from "./views/LandingView.jsx";
import ProjectView from "./views/ProjectView.jsx";
import ProjectsView from "./views/ProjectsView.jsx";
import AccountsView from "./views/AccountsView.jsx";
import PublishingView from "./views/PublishingView.jsx";
import AuthView from "./views/AuthView.jsx";
import SettingsView from "./views/SettingsView.jsx";
import AdminView from "./views/AdminView.jsx";
import UserMenu from "./components/UserMenu.jsx";
import ScrollToTop from "./components/ScrollToTop.jsx";
import { ArrowRight, Spinner } from "./components/Icons.jsx";
import { refreshAuth, useAuth } from "./auth.js";
import { navigate } from "./router.js";

// Tiny hash router: refresh-safe, shareable URLs, no dependency.
//   #/              landing (public)
//   #/login #/signup
//   #/projects      library            (signed in)
//   #/p/<id>        project, live      (signed in)
//   #/publishing    publish queue      (signed in)
//   #/accounts      connected channels (signed in)
//   #/settings      account settings   (signed in)
//   #/admin         admin portal       (staff / super admin)

function parseHash() {
  const raw = window.location.hash.replace(/^#/, "") || "/";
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
  ["Channels", "/accounts"],
];

const PUBLIC = new Set(["/", "/login", "/signup"]);

function MenuIcon({ open }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
    </svg>
  );
}

export default function App() {
  const { path, params } = useRoute();
  const { user, loading, isAdmin } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // A 401 anywhere means the session ended (logout elsewhere, suspension, expiry).
  useEffect(() => {
    const on = async (e) => {
      if (e.detail !== 401) return;
      const u = await refreshAuth();
      const p = parseHash().path;
      if (!u && !PUBLIC.has(p)) navigate(`/login?next=${encodeURIComponent(p)}`);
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

  const projectMatch = path.match(/^\/p\/([A-Za-z0-9_-]{12})$/);
  const onLanding = path === "/";
  const onAuth = path === "/login" || path === "/signup";
  const needsUser = !PUBLIC.has(path);
  const needsAdmin = path === "/admin";

  // Route guards.
  useEffect(() => {
    if (loading) return;
    if (needsUser && !user) navigate(`/login?next=${encodeURIComponent(path)}`);
    else if (needsAdmin && user && !isAdmin) navigate("/projects");
  }, [loading, user, isAdmin, needsUser, needsAdmin, path]);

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
  const startFree = () => (user ? scrollTo("start") : navigate("/signup"));

  let view;
  if (needsUser && (loading || !user)) {
    view = <div className="grid place-items-center py-40 text-clay"><Spinner width="30" height="30" /></div>;
  } else if (path === "/login") view = <AuthView key="login" mode="login" params={params} />;
  else if (path === "/signup") view = <AuthView key="signup" mode="signup" params={params} />;
  else if (projectMatch) view = <ProjectView key={projectMatch[1]} projectId={projectMatch[1]} />;
  else if (path === "/projects") view = <ProjectsView />;
  else if (path === "/publishing") view = <PublishingView />;
  else if (path === "/accounts") view = <AccountsView params={params} />;
  else if (path === "/settings") view = <SettingsView />;
  else if (path === "/admin") view = isAdmin ? <AdminView params={params} /> : null;
  else view = <LandingView onCreated={(id) => navigate(`/p/${id}`)} />;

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
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className={`sticky top-0 z-40 border-b backdrop-blur-xl transition-colors duration-300 ${headerCls}`}>
        <div className="wrap flex h-16 items-center justify-between gap-4">
          <Logo light={dark} size={30} onClick={() => (onLanding ? window.scrollTo({ top: 0, behavior: "smooth" }) : navigate(user ? "/projects" : "/"))} />

          <nav className="hidden items-center gap-1 lg:flex">
            {onLanding
              ? MARKETING_NAV.map(([label, id]) => (
                  <button key={id} onClick={() => scrollTo(id)} className="nav-link-dark">{label}</button>
                ))
              : user && APP_NAV.map(([label, to]) => (
                  <a key={to} href={`#${to}`} className={`nav-link ${isActive(to) ? "nav-link-on" : ""}`}>{label}</a>
                ))}
            {!onLanding && user && isAdmin && (
              <a href="#/admin" className={`nav-link ${path === "/admin" ? "nav-link-on" : ""}`}>Admin</a>
            )}
          </nav>

          <div className="flex items-center gap-2">
            {loading ? null : user ? (
              <>
                {onLanding ? (
                  <a href="#/projects" className="nav-link-dark hidden sm:inline-flex">Dashboard</a>
                ) : (
                  <a href="#/" onClick={(e) => { e.preventDefault(); navigate("/"); setTimeout(() => document.getElementById("start")?.scrollIntoView({ behavior: "smooth" }), 80); }}
                    className="btn-primary hidden px-5 py-2.5 text-sm sm:inline-flex">+ New project</a>
                )}
                <UserMenu user={user} dark={dark} />
              </>
            ) : (
              <>
                <a href="#/login" className={`${dark ? "nav-link-dark" : "nav-link"} hidden sm:inline-flex`}>Log in</a>
                <button onClick={startFree} className="btn-accent hidden px-5 py-2.5 text-sm sm:inline-flex">
                  Start free <ArrowRight width="16" height="16" />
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
            <nav className="wrap grid animate-fade-up gap-1 py-4">
              {onLanding
                ? MARKETING_NAV.map(([label, id]) => (
                    <button key={id} onClick={() => scrollTo(id)} className="rounded-xl px-3 py-3 text-left text-base font-semibold text-cream-100/85 hover:bg-white/5">{label}</button>
                  ))
                : user && [...APP_NAV, ...(isAdmin ? [["Admin", "/admin"]] : []), ["Settings", "/settings"]].map(([label, to]) => (
                    <a key={to} href={`#${to}`} className={`rounded-xl px-3 py-3 text-base font-semibold ${isActive(to) ? "bg-clay-100 text-clay-600" : "text-ink-600 hover:bg-cream-100"}`}>{label}</a>
                  ))}
              {!user && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <a href="#/login" className={dark ? "btn-light py-3 text-sm" : "btn-ghost py-3 text-sm"}>Log in</a>
                  <a href="#/signup" className="btn-accent py-3 text-sm">Start free</a>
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
            <p className="text-center">© {new Date().getFullYear()} ReelForge · Find, frame, caption, publish.</p>
          </div>
        </footer>
      )}
      <ScrollToTop key={path} />
    </div>
  );
}
