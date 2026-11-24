import { useUI } from "../ui/UIProvider.jsx";
import { useCreateProject } from "../hooks/useCreateProject.js";
import LandingView from "../views/LandingView.jsx";

export default function LandingPage() {
  const { openAuth } = useUI();
  const { create, submitting, error } = useCreateProject();
  return <LandingView onCreate={create} submitting={submitting} error={error} plan={null} onUpgrade={openAuth} />;
}
