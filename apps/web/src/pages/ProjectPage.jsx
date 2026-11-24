import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { useUI } from "../ui/UIProvider.jsx";
import ProjectView from "../views/ProjectView.jsx";

export default function ProjectPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { openAuth } = useUI();
  const navigate = useNavigate();

  return (
    <ProjectView
      key={id}
      projectId={id}
      onNew={() => navigate(user ? "/workspace" : "/")}
      onBack={() => navigate(user ? "/projects" : "/")}
      onSignIn={openAuth}
    />
  );
}
