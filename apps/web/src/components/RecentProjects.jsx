import { useProjectList } from "../views/ProjectsView.jsx";
import ProjectTile from "./ProjectTile.jsx";

export default function RecentProjects() {
  const { projects } = useProjectList();
  if (!projects?.length) return null;
  return (
    <div className="mx-auto mt-14 max-w-5xl">
      <div className="mb-4 flex items-end justify-between">
        <h2 className="text-lg font-semibold">Your recent projects</h2>
        <a href="#/projects" className="text-sm font-medium text-clay hover:text-clay-600">See all →</a>
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {projects.slice(0, 4).map((p, i) => <ProjectTile key={p.id} p={p} index={i} />)}
      </div>
    </div>
  );
}
