import { Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./auth/AuthContext.jsx";
import { Spinner } from "./components/Icons.jsx";
import CookieConsent from "./components/CookieConsent.jsx";
import MarketingLayout from "./layouts/MarketingLayout.jsx";
import ShellLayout from "./layouts/ShellLayout.jsx";
import LandingPage from "./pages/LandingPage.jsx";
import WorkspacePage from "./pages/WorkspacePage.jsx";
import ProjectsPage from "./pages/ProjectsPage.jsx";
import ProjectPage from "./pages/ProjectPage.jsx";
import BillingPage from "./pages/BillingPage.jsx";
import PublishedView from "./views/dashboard/PublishedView.jsx";
import AnalyticsView from "./views/dashboard/AnalyticsView.jsx";
import AssetsView from "./views/dashboard/AssetsView.jsx";
import AdminPortal from "./views/AdminPortal.jsx";

export default function App() {
  const { user, ready } = useAuth();

  if (!ready) {
    return <div className="grid min-h-screen place-items-center text-clay"><Spinner width="28" height="28" /></div>;
  }

  return (
    <>
      <Routes>
        {/* Separate super-admin area */}
        <Route path="/admin" element={<AdminPortal />} />

        {user ? (
          <Route element={<ShellLayout />}>
            <Route path="/workspace" element={<WorkspacePage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/projects/:id" element={<ProjectPage />} />
            <Route path="/published" element={<PublishedView />} />
            <Route path="/assets" element={<AssetsView />} />
            <Route path="/analytics" element={<AnalyticsView />} />
            <Route path="/billing" element={<BillingPage />} />
            <Route path="*" element={<Navigate to="/workspace" replace />} />
          </Route>
        ) : (
          <Route element={<MarketingLayout />}>
            <Route path="/" element={<LandingPage />} />
            <Route path="/projects/:id" element={<ProjectPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
      </Routes>
      <CookieConsent />
    </>
  );
}
