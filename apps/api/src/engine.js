// Spawns the Python clip engine and maps its stdout to live job progress.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

import { ENGINE_DIR, PROJECTS_DIR, PYTHON_BIN } from "./paths.js";
import { markStage, updateProject } from "./store.js";
import { persistProject, persistClips } from "./db.js";

// Map a leading "[token ...]" log prefix to one of the UI stages.
function stageFromLine(line) {
  const m = line.match(/^\[([a-z]+)(?::[a-z]+)?(?:\s+clip_\d+)?\]/i);
  if (!m) return null;
  const token = m[1].toLowerCase();
  if (token === "ingest") return "ingest";
  if (token === "transcribe") return "transcribe";
  if (token === "analyze") return "analyze";
  if (token === "select") return "select";
  if (["reframe", "render", "caption", "qa", "plan"].includes(token)) return "render";
  return null;
}

// A friendly, non-technical status line for the UI.
function friendlyMessage(stage, line) {
  if (stage === "render") {
    const m = line.match(/clip_(\d+)/);
    if (m) return `Reframing and captioning clip ${parseInt(m[1], 10)}…`;
    return "Reframing and captioning clips…";
  }
  return {
    ingest: "Preparing your video…",
    transcribe: "Transcribing the audio…",
    analyze: "Analyzing speech and scenes…",
    select: "Finding the best moments…",
  }[stage] || "Working…";
}

export function runEngine(project) {
  const { id, source, options } = project;
  const args = [
    "-m", "reelforge", "run", source.input,
    "--work-dir", PROJECTS_DIR,
    "--project", id,
    "--model", options.model,
    "--aspect", options.aspect,
    "--caption-style", options.captionStyle,
    "--n", String(options.n),
  ];
  // spawn() passes argv without a shell, so the JSON string needs no escaping.
  if (options.caption) args.push("--caption-config", JSON.stringify(options.caption));
  if (options.language) args.push("--language", options.language);
  args.push(options.denoise ? "--denoise" : "--no-denoise");
  args.push(options.trimSilence ? "--trim-silence" : "--no-trim-silence");

  updateProject(id, { status: "running" });
  const child = spawn(PYTHON_BIN, args, { cwd: ENGINE_DIR });

  const rl = readline.createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    const stage = stageFromLine(line);
    // Only surface a clean, user-facing status for recognized stages — raw
    // engine logs (ffmpeg commands, QA lines, warnings) are never shown.
    if (stage) {
      markStage(id, stage, "running");
      updateProject(id, { message: friendlyMessage(stage, line) });
    }
  });

  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d.toString(); });

  child.on("close", (code) => {
    if (code === 0) {
      const clips = readManifestClips(id);
      for (const s of Object.keys(project.stages)) markStage(id, s, "done");
      updateProject(id, { status: "done", clips, message: `Done — ${clips.length} clips` });
      persistProject(project).then(() => persistClips(id, clips));
    } else {
      updateProject(id, {
        status: "error",
        error: stderr.trim().split("\n").slice(-6).join("\n") || `engine exited ${code}`,
      });
      persistProject(project);
    }
  });

  return child;
}

function readManifestClips(id) {
  const manifestPath = path.join(PROJECTS_DIR, id, "manifest.json");
  try {
    const m = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
    return (m.clips || [])
      .filter((c) => c.status === "ready")
      .map((c) => ({
        id: c.id,
        title: c.title || null,
        start: c.start,
        end: c.end,
        duration: c.end != null && c.start != null ? +(c.end - c.start).toFixed(1) : null,
        score: c.score != null ? +c.score.toFixed(3) : null,
        aspect: c.aspect,
        hasThumb: !!c.thumb,
      }));
  } catch {
    return [];
  }
}

// Resolve a clip's on-disk file by extension (.mp4/.jpg/.srt).
export function clipFile(id, clipId, ext) {
  const safe = /^clip_\d+$/.test(clipId) ? clipId : null;
  if (!safe) return null;
  const file = path.join(PROJECTS_DIR, id, "clips", `${safe}${ext}`);
  return fs.existsSync(file) ? file : null;
}
