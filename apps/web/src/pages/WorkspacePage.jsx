import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { useUI } from "../ui/UIProvider.jsx";
import { useCreateProject } from "../hooks/useCreateProject.js";
import HomeView from "../views/dashboard/HomeView.jsx";

export default function WorkspacePage() {
  const { user } = useAuth();
  const { openPlans } = useUI();
  const navigate = useNavigate();
  const { create, submitting, error } = useCreateProject();

  return (
    <HomeView
      onOpen={(id) => navigate(`/projects/${id}`)}
      onSeeAll={() => navigate("/projects")}
      plan={user?.plan || null}
      onUpgrade={openPlans}
      onCreate={create}
      submitting={submitting}
      error={error}
    />
  );
}
