// Assembles everything the desktop app ships with into build-resources/,
// which electron-builder copies next to the app (resources/...):
//
//   python/   a self-contained Python (the engine's interpreter + its libraries),
//             so users don't need Python installed
//   engine/   the clip engine (Python package + face-detection model)
//   api/      the local API server + its node_modules (no .env, no tests)
//   web/      the built web app
//   bin/      ffmpeg.exe + ffprobe.exe
//
// Run from the repo with:  pnpm --dir apps/desktop prepare-resources
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const DESK = path.resolve(__dirname, "..");
const ROOT = path.resolve(DESK, "..", "..");
// Keep any pre-existing build-resources (including user-supplied assets) intact.
const OUT = path.join(DESK, "build-resources-v11");

const log = (m) => console.log(`[prepare] ${m}`);
const rel = (p) => path.relative(ROOT, p);

function copy(from, to, skip = () => false) {
  fs.cpSync(from, to, {
    recursive: true,
    dereference: true,
    filter: (src) => !skip(src.replace(/\\/g, "/")),
  });
}

function sizeOf(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    n += e.isDirectory() ? sizeOf(p) : fs.statSync(p).size;
  }
  return n;
}

// ------------------------------------------------------------------ clean
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// ------------------------------------------------------------------ web
log("building the web app...");
execSync("npm run build", {
  cwd: path.join(ROOT, "apps", "web"),
  stdio: "inherit",
  env: { ...process.env, VITE_DESKTOP_APP: "1" },
});
copy(path.join(ROOT, "apps", "web", "dist"), path.join(OUT, "web"));

// ------------------------------------------------------------------ api
log("copying the API...");
const apiDir = path.join(ROOT, "apps", "api");
if (!fs.existsSync(path.join(apiDir, "node_modules", "express"))) {
  execSync("npm install --omit=dev", { cwd: apiDir, stdio: "inherit" });
}
copy(apiDir, path.join(OUT, "api"), (s) =>
  /\/\.env(\.|$)/.test(s) || /\/test(\/|$)/.test(s) || /\/data(\/|$)/.test(s) || /\.log$/.test(s));

// ------------------------------------------------------------------ engine
log("copying the engine...");
const engineDir = path.join(ROOT, "engine");
copy(path.join(engineDir, "reelforge"), path.join(OUT, "engine", "reelforge"),
  (s) => s.includes("/__pycache__") || s.endsWith(".pyc"));
fs.mkdirSync(path.join(OUT, "engine", "models"), { recursive: true });
for (const f of fs.readdirSync(path.join(engineDir, "models"))) {
  if (/\.onnx$/i.test(f)) fs.copyFileSync(path.join(engineDir, "models", f), path.join(OUT, "engine", "models", f));
}

// ------------------------------------------------------------------ python
// A venv only points at the Python it was made from, so ship that Python
// itself (trimmed) and put the venv's libraries inside it.
const cfg = fs.readFileSync(path.join(engineDir, ".venv", "pyvenv.cfg"), "utf-8");
const home = (cfg.match(/^home\s*=\s*(.+)$/m) || [])[1]?.trim();
if (!home || !fs.existsSync(path.join(home, "python.exe"))) throw new Error(`Python not found at ${home}`);
log(`copying Python from ${home}...`);
const pyOut = path.join(OUT, "python");
const pyHome = home.replace(/\\/g, "/");
copy(home, pyOut, (s) => {
  const r = s.slice(pyHome.length).toLowerCase();
  return /^\/(doc|tools|include|libs|scripts|tcl)(\/|$)/.test(r)
    || /^\/lib\/(test|idlelib|tkinter|turtledemo|ensurepip|site-packages)(\/|$)/.test(r)
    || r.includes("/__pycache__");
});
log("adding the engine's libraries...");
copy(path.join(engineDir, ".venv", "Lib", "site-packages"), path.join(pyOut, "Lib", "site-packages"),
  (s) => s.includes("/__pycache__") || /\/site-packages\/(pip|pip-[^/]*\.dist-info)(\/|$)/.test(s));

// ------------------------------------------------------------------ ffmpeg
const binSrc = path.join(ROOT, "assets", "bin");
for (const exe of ["ffmpeg.exe", "ffprobe.exe"]) {
  if (!fs.existsSync(path.join(binSrc, exe))) throw new Error(`Missing ${rel(path.join(binSrc, exe))}: put FFmpeg there first.`);
}
copy(binSrc, path.join(OUT, "bin"));

// ------------------------------------------------------------------ brand
fs.copyFileSync(path.join(ROOT, "config", "brand.json"), path.join(DESK, "brand.json"));

for (const d of fs.readdirSync(OUT)) log(`${d.padEnd(8)} ${(sizeOf(path.join(OUT, d)) / 1048576).toFixed(0)} MB`);
log("done");
