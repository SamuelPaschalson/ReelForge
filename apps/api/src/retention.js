// Storage retention: RinDrow doesn't keep videos. Small files (titles, transcripts,
// captions, thumbnails, plans) stay so projects and post history still read well;
// every heavy media file is deleted on a fixed clock:
//   * the source video and anything extracted from it (audio, recap footage):
//     SOURCE_HOURS after the project last finished (default 48 h), 24 h after a failure;
//   * finished videos (clips, parts, recaps): MEDIA_DAYS after they were made
//     (default 6 days, never more than 7), but never while a scheduled post still needs one;
//   * stray uploads, scratch folders and explainer videos on the same clocks.
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, PROJECTS_DIR, UPLOADS_DIR } from "./paths.js";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const MEDIA_EXT = new Set([".mp4", ".mkv", ".webm", ".mov", ".m4v", ".avi", ".flv", ".ts", ".m4a", ".mp3", ".wav", ".aac", ".opus", ".ogg", ".flac", ".part"]);
const isMedia = (f) => MEDIA_EXT.has(path.extname(f).toLowerCase());

export function retentionConfig(getSetting = () => null) {
  const num = (k, d) => { const v = Number(getSetting(k) ?? process.env[k]); return Number.isFinite(v) && v > 0 ? v : d; };
  // RETENTION_ENABLED=false keeps everything until it's deleted by hand (e.g. your own install).
  const enabled = String(getSetting("RETENTION_ENABLED") ?? process.env.RETENTION_ENABLED ?? "true").trim().toLowerCase() !== "false";
  return {
    enabled,
    sourceMs: Math.min(7 * DAY, Math.max(HOUR, num("RETENTION_SOURCE_HOURS", 48) * HOUR)),
    failedMs: Math.min(7 * DAY, Math.max(HOUR, num("RETENTION_FAILED_HOURS", 24) * HOUR)),
    mediaMs: Math.min(7 * DAY, Math.max(DAY, num("RETENTION_MEDIA_DAYS", 6) * DAY)),
    strayMs: DAY,
  };
}

/** When a project's files go: { sourceAt, mediaAt } (ms), or nulls while it's working. */
export function deadlines(p, cfg) {
  if (["queued", "running"].includes(p.status)) return { sourceAt: null, mediaAt: null };
  const end = p.finishedAt || p.createdAt || 0;
  const failed = p.status !== "done";
  return {
    sourceAt: end + (failed ? cfg.failedMs : cfg.sourceMs),
    mediaAt: end + (failed ? cfg.failedMs : cfg.mediaMs),
  };
}

function walk(dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, out);
    else out.push(f);
  }
  return out;
}

function remove(f) {
  try {
    const size = fs.statSync(f).size;
    fs.rmSync(f, { force: true });
    return size;
  } catch {
    return 0;
  }
}

const inside = (f, dir) => {
  const rel = path.relative(dir, f);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel);
};

/** Files of a project, split into the source side and the finished videos. */
export function mediaFiles(p, projectsDir = PROJECTS_DIR, uploadsDir = UPLOADS_DIR) {
  const dir = path.join(projectsDir, p.id);
  const source = [];
  const finished = [];
  for (const f of walk(dir)) {
    if (!isMedia(f)) continue;
    const rel = path.relative(dir, f).split(path.sep);
    if (rel[0] === "clips" && rel.length === 2 && /^clip_\d+\.mp4$/.test(rel[1])) finished.push(f);
    else source.push(f); // source.mp4, audio.wav, recap footage/narration/recap.mp4, reaction uploads, render leftovers
  }
  // the uploaded original lives in uploads/
  const input = p.source?.dubOf ? null : p.source?.input; // a language version borrows its original's file
  if (input && inside(path.resolve(input), uploadsDir) && fs.existsSync(input)) source.push(path.resolve(input));
  return { source, finished };
}

/**
 * One pass. deps: { projects: [], pendingClips(projectId) -> Set(clipId), mark(id, patch), now, cfg }
 * Returns { bytes, files, projects }.
 */
export function purge({ projects, pendingClips = () => new Set(), mark = () => {}, now = Date.now(), cfg, projectsDir = PROJECTS_DIR, uploadsDir = UPLOADS_DIR, dataDir = DATA_DIR }) {
  let bytes = 0;
  let files = 0;
  let touched = 0;
  const known = new Set();
  for (const p of projects) {
    known.add(p.id);
    const { sourceAt, mediaAt } = deadlines(p, cfg);
    if (!sourceAt) continue;
    const { source, finished } = mediaFiles(p, projectsDir, uploadsDir);
    let did = false;
    const patch = {};
    if (now >= sourceAt && source.length) {
      for (const f of source) { const b = remove(f); bytes += b; files += 1; }
      did = true;
    }
    if (now >= sourceAt && !p.sourcePurgedAt) patch.sourcePurgedAt = now;
    if (now >= mediaAt) {
      const keep = pendingClips(p.id);
      let kept = 0;
      for (const f of finished) {
        const clipId = path.basename(f, ".mp4");
        if (keep.has(clipId)) { kept += 1; continue; } // a scheduled post still needs it
        bytes += remove(f);
        files += 1;
        did = true;
      }
      if (!kept && !p.mediaPurgedAt) patch.mediaPurgedAt = now;
    }
    if (Object.keys(patch).length) mark(p.id, patch);
    if (did) touched += 1;
  }
  // uploads nobody owns any more (failed or abandoned uploads)
  for (const f of walk(uploadsDir)) {
    const id = path.basename(f).split(".")[0];
    if (known.has(id)) continue;
    try { if (now - fs.statSync(f).mtimeMs < cfg.strayMs) continue; } catch { continue; }
    bytes += remove(f);
    files += 1;
  }
  // scratch folders (Style Clone downloads) and finished explainer videos
  for (const f of walk(path.join(dataDir, "style-clone"))) {
    try { if (now - fs.statSync(f).mtimeMs >= cfg.strayMs) { bytes += remove(f); files += 1; } } catch { /* gone */ }
  }
  for (const f of walk(path.join(dataDir, "explainers"))) {
    if (!isMedia(f)) continue;
    try { if (now - fs.statSync(f).mtimeMs >= cfg.mediaMs) { bytes += remove(f); files += 1; } } catch { /* gone */ }
  }
  removeEmptyDirs(path.join(dataDir, "style-clone"));
  return { bytes, files, projects: touched };
}

function removeEmptyDirs(dir) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) if (e.isDirectory()) {
    const d = path.join(dir, e.name);
    removeEmptyDirs(d);
    try { if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch { /* in use */ }
  }
}
