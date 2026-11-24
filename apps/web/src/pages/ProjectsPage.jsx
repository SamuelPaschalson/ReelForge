import { useNavigate } from "react-router-dom";
import DashboardView from "../views/DashboardView.jsx";

export default function ProjectsPage() {
  const navigate = useNavigate();
  return <DashboardView onOpen={(id) => navigate(`/projects/${id}`)} onNew={() => navigate("/workspace")} />;
}
