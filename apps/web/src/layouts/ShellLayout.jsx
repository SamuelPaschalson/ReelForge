import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { useUI } from "../ui/UIProvider.jsx";
import DashboardShell from "../components/DashboardShell.jsx";

export default function ShellLayout() {
  const { user } = useAuth();
  const { openPlans, openBrand, openConnections } = useUI();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  if (!user) return <Navigate to="/" replace />;

  return (
    <DashboardShell
      pathname={pathname}
      onNavigate={(p) => navigate(p)}
      onUpgrade={openPlans}
      onBrandKit={openBrand}
      onConnections={openConnections}
      onBilling={() => navigate("/billing")}
    >
      <Outlet />
    </DashboardShell>
  );
}
