// Resolved filesystem locations + the Python engine entrypoint.
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
// The desktop build passes its own locations (the install folder isn't the repo).
export const ENGINE_DIR = path.resolve(process.env.REELFORGE_ENGINE_DIR || path.join(REPO_ROOT, "engine"));
export const WEB_DIST = path.resolve(process.env.REELFORGE_WEB_DIST || path.join(REPO_ROOT, "apps", "web", "dist"));
export const DATA_DIR = path.resolve(process.env.REELFORGE_DATA_DIR || path.join(REPO_ROOT, "data"));
export const PROJECTS_DIR = path.join(DATA_DIR, "projects");
export const UPLOADS_DIR = path.join(DATA_DIR, "uploads");

// Prefer the engine's venv Python; fall back to PYTHON_BIN or "python".
function resolvePython() {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  const candidates = [
    path.join(ENGINE_DIR, ".venv", "Scripts", "python.exe"), // Windows
    path.join(ENGINE_DIR, ".venv", "bin", "python"), // POSIX
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return process.platform === "win32" ? "python" : "python3";
}
export const PYTHON_BIN = resolvePython();

for (const dir of [DATA_DIR, PROJECTS_DIR, UPLOADS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}
