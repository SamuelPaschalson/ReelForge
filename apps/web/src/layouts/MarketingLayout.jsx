import { Outlet, useNavigate } from "react-router-dom";
import Logo from "../components/Logo.jsx";
import AccountMenu from "../components/AccountMenu.jsx";
import { ArrowRight } from "../components/Icons.jsx";

const NAV = [["Features", "#features"], ["How it works", "#how"], ["Pricing", "#pricing"], ["FAQ", "#faq"]];

export default function MarketingLayout() {
  const navigate = useNavigate();
  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-40 border-b border-white/50 bg-cream/60 backdrop-blur-xl">
        <div className="wrap flex items-center justify-between py-3.5">
          <Logo onClick={() => navigate("/")} />
          <nav className="hidden items-center gap-7 md:flex">
            {NAV.map(([label, href]) => (
              <a key={href} href={href} className="text-sm font-medium text-ink-600 transition hover:text-ink">{label}</a>
            ))}
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <AccountMenu />
            <a href="#top" className="btn-primary px-5 py-2.5 text-sm">Upload a video <ArrowRight width="16" height="16" /></a>
          </div>
        </div>
      </header>

      <main><Outlet /></main>

      <footer className="border-t border-white/50 bg-paper/40 backdrop-blur-xl">
        <div className="wrap flex flex-col items-center justify-between gap-4 py-8 text-sm text-ink-400 sm:flex-row">
          <Logo onClick={() => navigate("/")} />
          <p>Local clip engine — transcribe, score, reframe, caption, export.</p>
        </div>
      </footer>
    </div>
  );
}
