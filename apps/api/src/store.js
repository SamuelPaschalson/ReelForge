// In-memory project/job store.
//
// The filesystem (engine `out/<project>/`) is the source of truth for artifacts;
// this store tracks live job status + parsed progress so the UI can poll. A
// MySQL-backed store can implement the same small interface later (schema in
// db/schema.sql) without touching the routes.

const projects = new Map();

export const STAGES = ["ingest", "transcribe", "analyze", "select", "render"];

export function createProject({ id, source, options, userId = null }) {
  const project = {
    id,
    userId,
    source, // { kind: 'upload'|'url', name, input }
    options,
    status: "queued", // queued | running | done | error
    createdAt: Date.now(),
    updatedAt: Date.now(),
    stages: Object.fromEntries(STAGES.map((s) => [s, "pending"])), // pending|running|done
    message: "",
    clips: [],
    error: null,
  };
  projects.set(id, project);
  return project;
}

export function getProject(id) {
  return projects.get(id);
}

export function removeProject(id) {
  projects.delete(id);
}

export function listProjects() {
  return [...projects.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function updateProject(id, patch) {
  const p = projects.get(id);
  if (!p) return;
  Object.assign(p, patch, { updatedAt: Date.now() });
  return p;
}

export function markStage(id, stage, state) {
  const p = projects.get(id);
  if (!p || !(stage in p.stages)) return;
  // Mark everything before this stage done when a later stage starts.
  if (state === "running") {
    const idx = STAGES.indexOf(stage);
    for (let i = 0; i < idx; i++) {
      if (p.stages[STAGES[i]] !== "done") p.stages[STAGES[i]] = "done";
    }
  }
  p.stages[stage] = state;
  p.updatedAt = Date.now();
}
