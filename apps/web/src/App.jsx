import { useState } from "react";
import Logo from "./components/Logo.jsx";
import LandingView from "./views/LandingView.jsx";
import ProjectView from "./views/ProjectView.jsx";
import { createProject } from "./api.js";
import { ArrowRight } from "./components/Icons.jsx";

const NAV = [
  ["Features", "#features"],
  ["How it works", "#how"],
  ["Pricing", "#pricing"],
  ["FAQ", "#faq"],
];

export default function App() {
  const [projectId, setProjectId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function handleCreate(payload) {
    setSubmitting(true);
    setError(null);
    try {
      const { id } = await createProject(payload);
      setProjectId(id);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e.message || "Could not start the job.");
    } finally {
      setSubmitting(false);
    }
  }

  const onLanding = !projectId;
  const reset = () => { setProjectId(null); setError(null); };

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-cream/80 backdrop-blur-md">
        <div className="wrap flex items-center justify-between py-3.5">
          <Logo onClick={reset} />
          {onLanding && (
            <>
              <nav className="hidden items-center gap-7 md:flex">
                {NAV.map(([label, href]) => (
                  <a key={href} href={href} className="text-sm font-medium text-ink-600 transition hover:text-ink">
                    {label}
                  </a>
                ))}
              </nav>
              <a href="#top" className="btn-primary px-5 py-2.5 text-sm">
                Upload a video <ArrowRight width="16" height="16" />
              </a>
            </>
          )}
        </div>
      </header>

      <main>
        {projectId ? (
          <ProjectView projectId={projectId} onNew={reset} />
        ) : (
          <LandingView onCreate={handleCreate} submitting={submitting} error={error} />
        )}
      </main>

      <footer className="border-t border-line bg-cream-50">
        <div className="wrap flex flex-col items-center justify-between gap-4 py-8 text-sm text-ink-400 sm:flex-row">
          <Logo onClick={reset} />
          <p>Local clip engine — transcribe, score, reframe, caption, export.</p>
        </div>
      </footer>
    </div>
  );
}
