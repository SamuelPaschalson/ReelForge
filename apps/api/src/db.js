// MySQL persistence (optional, durable layer).
//
// Enabled only when MySQL env vars are set AND reachable. Otherwise every
// function is a safe no-op and the API runs purely in-memory. The in-memory
// store (store.js) remains the live layer for a running job's progress; this
// layer durably records projects + clips so finished work survives restarts
// and can power a history/dashboard view.

import mysql from "mysql2/promise";
import { STAGES } from "./store.js";

let pool = null;
let enabled = false;

function readConfig() {
  if (process.env.MYSQL_URL) return { url: process.env.MYSQL_URL };
  if (process.env.MYSQL_HOST || process.env.MYSQL_USER) {
    return {
      host: process.env.MYSQL_HOST || "127.0.0.1",
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER || "root",
      password: process.env.MYSQL_PASSWORD || "",
      database: process.env.MYSQL_DATABASE || "reelforge",
    };
  }
  return null;
}

export function dbEnabled() {
  return enabled;
}

export async function initDb() {
  const cfg = readConfig();
  if (!cfg) {
    console.log("[db] MySQL not configured — persistence disabled (in-memory only)");
    return;
  }
  try {
    if (cfg.url) {
      pool = mysql.createPool(cfg.url);
    } else {
      // Ensure the database exists, then pool against it.
      const boot = await mysql.createConnection({
        host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password,
      });
      await boot.query(`CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4`);
      await boot.end();
      pool = mysql.createPool({ ...cfg, waitForConnections: true, connectionLimit: 5 });
    }
    await ensureSchema();
    enabled = true;
    console.log("[db] MySQL persistence enabled");
  } catch (e) {
    console.warn(`[db] MySQL unavailable — using in-memory only: ${e.message}`);
    pool = null;
    enabled = false;
  }
}

async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id          VARCHAR(32)  NOT NULL PRIMARY KEY,
      status      VARCHAR(16)  NOT NULL,
      source_kind VARCHAR(16)  NOT NULL,
      source_name TEXT,
      options     JSON,
      stages      JSON,
      message     TEXT,
      error       TEXT,
      n_clips     INT          NOT NULL DEFAULT 0,
      created_at  BIGINT       NOT NULL,
      updated_at  BIGINT       NOT NULL,
      INDEX idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS clips (
      id          BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
      project_id  VARCHAR(32)  NOT NULL,
      clip_key    VARCHAR(16)  NOT NULL,
      title       TEXT,
      start_s     DECIMAL(10,3),
      end_s       DECIMAL(10,3),
      duration_s  DECIMAL(10,3),
      score       DECIMAL(6,4),
      aspect      VARCHAR(8),
      has_thumb   TINYINT(1)   NOT NULL DEFAULT 0,
      created_at  BIGINT       NOT NULL,
      UNIQUE KEY uq_clip (project_id, clip_key),
      INDEX idx_project (project_id),
      CONSTRAINT fk_clip_project FOREIGN KEY (project_id)
        REFERENCES projects(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

export async function persistProject(p) {
  if (!enabled) return;
  try {
    await pool.query(
      `INSERT INTO projects
         (id, status, source_kind, source_name, options, stages, message, error, n_clips, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE
         status=VALUES(status), stages=VALUES(stages), message=VALUES(message),
         error=VALUES(error), n_clips=VALUES(n_clips), updated_at=VALUES(updated_at)`,
      [
        p.id, p.status, p.source.kind, p.source.name,
        JSON.stringify(p.options), JSON.stringify(p.stages),
        p.message || null, p.error || null, p.clips.length,
        p.createdAt, p.updatedAt || Date.now(),
      ]
    );
  } catch (e) {
    console.warn(`[db] persistProject failed: ${e.message}`);
  }
}

export async function persistClips(id, clips) {
  if (!enabled || !clips.length) return;
  try {
    const rows = clips.map((c) => [
      id, c.id, c.title || null, c.start ?? null, c.end ?? null,
      c.duration ?? null, c.score ?? null, c.aspect || null, c.hasThumb ? 1 : 0, Date.now(),
    ]);
    await pool.query(
      `INSERT INTO clips
         (project_id, clip_key, title, start_s, end_s, duration_s, score, aspect, has_thumb, created_at)
       VALUES ?
       ON DUPLICATE KEY UPDATE title=VALUES(title), score=VALUES(score), has_thumb=VALUES(has_thumb)`,
      [rows]
    );
  } catch (e) {
    console.warn(`[db] persistClips failed: ${e.message}`);
  }
}

// Rebuild a store-shaped project (for GET when it isn't in the live store).
export async function loadProject(id) {
  if (!enabled) return null;
  try {
    const [[row]] = await pool.query(`SELECT * FROM projects WHERE id=?`, [id]);
    if (!row) return null;
    const [clipRows] = await pool.query(
      `SELECT * FROM clips WHERE project_id=? ORDER BY score DESC`, [id]
    );
    return rowToProject(row, clipRows);
  } catch (e) {
    console.warn(`[db] loadProject failed: ${e.message}`);
    return null;
  }
}

export async function loadRecent(limit = 50) {
  if (!enabled) return [];
  try {
    const [rows] = await pool.query(
      `SELECT id, status, source_name, n_clips, created_at
         FROM projects ORDER BY created_at DESC LIMIT ?`, [limit]
    );
    return rows.map((r) => ({
      id: r.id, status: r.status, name: r.source_name,
      createdAt: Number(r.created_at), nClips: r.n_clips,
    }));
  } catch (e) {
    console.warn(`[db] loadRecent failed: ${e.message}`);
    return [];
  }
}

function asJson(v) {
  return typeof v === "string" ? JSON.parse(v) : v || {};
}

function rowToProject(row, clipRows) {
  const stages = asJson(row.stages);
  return {
    id: row.id,
    status: row.status,
    source: { kind: row.source_kind, name: row.source_name },
    options: asJson(row.options),
    stages: STAGES.reduce((acc, s) => ((acc[s] = stages[s] || "pending"), acc), {}),
    message: row.message || "",
    error: row.error || null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    clips: clipRows.map((c) => ({
      id: c.clip_key,
      title: c.title,
      start: c.start_s != null ? Number(c.start_s) : null,
      end: c.end_s != null ? Number(c.end_s) : null,
      duration: c.duration_s != null ? Number(c.duration_s) : null,
      score: c.score != null ? Number(c.score) : null,
      aspect: c.aspect,
      hasThumb: !!c.has_thumb,
    })),
  };
}
