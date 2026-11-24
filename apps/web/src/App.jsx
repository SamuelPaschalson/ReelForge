import { useEffect, useState } from "react";
import Logo from "./components/Logo.jsx";
import LandingView from "./views/LandingView.jsx";
import ProjectView from "./views/ProjectView.jsx";
import ProjectsView from "./views/ProjectsView.jsx";
import AccountsView from "./views/AccountsView.jsx";
import PublishingView from "./views/PublishingView.jsx";
import { ArrowRight } from "./components/Icons.jsx";
import { getToken, setToken } from "./api.js";
import { navigate } from "./router.js";

// Tiny hash router: refresh-safe, shareable URLs, no dependency.
//   #/            landing + uploader
//   #/p/<id>      project (live)
//   #/projects    library
//   #/publishing  publish queue (live)
//   #/accounts    connected platforms

function parseHash() {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [pathPart, query = ""] = raw.split("?");
  return { path: pathPart, params: new URLSearchParams(query) };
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
  ["New", "/"],
  ["Projects", "/projects"],
  ["Publishing", "/publishing"],
  ["Accounts", "/accounts"],
];

function TokenPrompt({ onClose }) {
  const [value, setValue] = useState(getToken());
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="card w-full max-w-sm p-6 animate-pop-in" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold">Server access token</h3>
        <p className="mt-1 text-sm text-ink-500">This server requires the API_TOKEN configured on it.</p>
        <input className="input mt-4" type="password" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Paste token" autoFocus />
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary px-5 py-2.5 text-sm" onClick={() => { setToken(value.trim()); window.location.reload(); }}>Save</button>
        </div>
      </div>
    </div>
  );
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
  const [askToken, setAskToken] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const on = (e) => e.detail === 401 && setAskToken(true);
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
  const onLanding = path === "/" || path === "";
  const scrollTo = (id) => {
    setMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };
  const isActive = (to) => path === to || (to === "/projects" && !!projectMatch);

  let view;
  if (projectMatch) view = <ProjectView key={projectMatch[1]} projectId={projectMatch[1]} />;
  else if (path === "/projects") view = <ProjectsView />;
  else if (path === "/publishing") view = <PublishingView />;
  else if (path === "/accounts") view = <AccountsView params={params} />;
  else view = <LandingView onCreated={(id) => navigate(`/p/${id}`)} />;

  const dark = onLanding;
  const headerCls = dark
    ? `border-white/10 ${scrolled || menuOpen ? "bg-night/85" : "bg-night/40"}`
    : `border-line ${scrolled || menuOpen ? "bg-cream-50/90 shadow-soft" : "bg-cream-50/70"}`;

  return (
    <div className="flex min-h-screen flex-col">
      <header className={`sticky top-0 z-40 border-b backdrop-blur-xl transition-colors duration-300 ${headerCls}`}>
        <div className="wrap flex h-16 items-center justify-between gap-4">
          <Logo light={dark} size={30} onClick={() => (onLanding ? window.scrollTo({ top: 0, behavior: "smooth" }) : navigate("/"))} />

          <nav className="hidden items-center gap-1 lg:flex">
            {onLanding
              ? MARKETING_NAV.map(([label, id]) => (
                  <button key={id} onClick={() => scrollTo(id)} className="nav-link-dark">{label}</button>
                ))
              : APP_NAV.map(([label, to]) => (
                  <a key={to} href={`#${to}`} className={`nav-link ${isActive(to) ? "nav-link-on" : ""}`}>{label}</a>
                ))}
          </nav>

          <div className="flex items-center gap-2">
            {onLanding ? (
              <>
                <a href="#/projects" className="nav-link-dark hidden sm:inline-flex">My projects</a>
                <button onClick={() => scrollTo("start")} className="btn-accent hidden px-5 py-2.5 text-sm sm:inline-flex">
                  Start free <ArrowRight width="16" height="16" />
                </button>
              </>
            ) : (
              <a href="#/" className="btn-primary hidden px-5 py-2.5 text-sm sm:inline-flex">+ New project</a>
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
                : APP_NAV.map(([label, to]) => (
                    <a key={to} href={`#${to}`} className={`rounded-xl px-3 py-3 text-base font-semibold ${isActive(to) ? "bg-clay-100 text-clay-600" : "text-ink-600 hover:bg-cream-100"}`}>{label}</a>
                  ))}
              {onLanding ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <a href="#/projects" className="btn-light py-3 text-sm">My projects</a>
                  <button onClick={() => scrollTo("start")} className="btn-accent py-3 text-sm">Start free</button>
                </div>
              ) : (
                <a href="#/" className="btn-primary mt-2 py-3 text-sm">+ New project</a>
              )}
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">{view}</main>

      {!onLanding && (
        <footer className="border-t border-line bg-paper/60">
          <div className="wrap flex flex-col items-center justify-between gap-3 py-6 text-sm text-ink-400 sm:flex-row">
            <Logo size={24} onClick={() => navigate("/")} />
            <p className="text-center">Local AI clip studio · find, frame, caption, publish.</p>
          </div>
        </footer>
      )}
      {askToken && <TokenPrompt onClose={() => setAskToken(false)} />}
    </div>
  );
}
