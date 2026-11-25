// MySQL persistence (optional, durable layer).
//
// Enabled only when MySQL env vars are set AND reachable. Otherwise every
// function is a safe no-op and the API runs purely in-memory. The in-memory
// store (store.js) remains the live layer for a running job's progress; this
// layer durably records projects + clips so finished work survives restarts
// and can power a history/dashboard view.

import mysql from "mysql2/promise";
import { STAGES } from "./store.js";
import { encrypt, decrypt } from "./crypto.js";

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

// Add a column only if it's missing (MySQL has no portable ADD COLUMN IF NOT EXISTS).
async function ensureColumn(table, column, alterSql) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (!cols.length) await pool.query(alterSql);
}

async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id            VARCHAR(32)  NOT NULL PRIMARY KEY,
      email         VARCHAR(255) NOT NULL,
      name          VARCHAR(120),
      password_hash VARCHAR(100),                 -- null for OAuth-only accounts
      google_id     VARCHAR(64),
      role          ENUM('superadmin','staff','user') NOT NULL DEFAULT 'user',
      plan          ENUM('free','creator','pro')      NOT NULL DEFAULT 'free',
      status        ENUM('active','suspended')        NOT NULL DEFAULT 'active',
      credits       INT          NOT NULL DEFAULT 150,
      created_at    BIGINT       NOT NULL,
      updated_at    BIGINT       NOT NULL,
      UNIQUE KEY uq_email (email),
      UNIQUE KEY uq_google (google_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await ensureColumn("users", "credits", "ALTER TABLE users ADD COLUMN credits INT NOT NULL DEFAULT 150");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id          VARCHAR(32)  NOT NULL PRIMARY KEY,
      user_id     VARCHAR(32)  NULL,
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
      INDEX idx_created (created_at),
      INDEX idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS brand_profiles (
      id         VARCHAR(32) NOT NULL PRIMARY KEY,
      user_id    VARCHAR(32) NOT NULL,
      name       VARCHAR(120) NOT NULL,
      config     JSON NOT NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_user (user_id),
      CONSTRAINT fk_brand_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS social_accounts (
      id           VARCHAR(32)  NOT NULL PRIMARY KEY,
      user_id      VARCHAR(32)  NOT NULL,
      platform     VARCHAR(24)  NOT NULL,
      account_name VARCHAR(255),
      account_ref  VARCHAR(255),
      access_token TEXT,
      refresh_token TEXT,
      expires_at   BIGINT,
      created_at   BIGINT       NOT NULL,
      UNIQUE KEY uq_user_platform (user_id, platform),
      INDEX idx_user (user_id),
      CONSTRAINT fk_social_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS publishing_jobs (
      id           VARCHAR(32)  NOT NULL PRIMARY KEY,
      user_id      VARCHAR(32)  NOT NULL,
      project_id   VARCHAR(32)  NOT NULL,
      clip_key     VARCHAR(16)  NOT NULL,
      platform     VARCHAR(24)  NOT NULL,
      status       VARCHAR(16)  NOT NULL,
      title        TEXT,
      description  TEXT,
      privacy      VARCHAR(16),
      scheduled_at BIGINT,
      result_url   TEXT,
      error        TEXT,
      created_at   BIGINT       NOT NULL,
      updated_at   BIGINT       NOT NULL,
      INDEX idx_user (user_id),
      INDEX idx_due (status, scheduled_at),
      CONSTRAINT fk_pub_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // Guarded add for databases created before user ownership existed.
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'projects' AND COLUMN_NAME = 'user_id'`
  );
  if (!cols.length) {
    await pool.query(`ALTER TABLE projects ADD COLUMN user_id VARCHAR(32) NULL, ADD INDEX idx_user (user_id)`);
  }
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
         (id, user_id, status, source_kind, source_name, options, stages, message, error, n_clips, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE
         status=VALUES(status), stages=VALUES(stages), message=VALUES(message),
         error=VALUES(error), n_clips=VALUES(n_clips), updated_at=VALUES(updated_at)`,
      [
        p.id, p.userId || null, p.status, p.source.kind, p.source.name,
        JSON.stringify(p.options), JSON.stringify(p.stages),
        p.message || null, p.error || null, p.clips.length,
        p.createdAt, p.updatedAt || Date.now(),
      ]
    );
  } catch (e) {
    console.warn(`[db] persistProject failed: ${e.message}`);
  }
}

// Delete one project (cascades its clips) + its publishing jobs.
export async function deleteProjectDb(id) {
  if (!enabled) return;
  await pool.query(`DELETE FROM publishing_jobs WHERE project_id=?`, [id]);
  await pool.query(`DELETE FROM projects WHERE id=?`, [id]);
}

// Bulk cleanup: remove every project + clip + publishing job (keeps accounts).
export async function clearAllProjects() {
  if (!enabled) return 0;
  await pool.query(`DELETE FROM publishing_jobs`);
  const [r] = await pool.query(`DELETE FROM projects`);
  return r.affectedRows;
}

// All of a user's rendered clips across projects (the assets library).
export async function listUserClips(userId, limit = 300) {
  if (!enabled) return [];
  const [rows] = await pool.query(
    `SELECT c.project_id, c.clip_key, c.title, c.score, c.duration_s, c.aspect, c.has_thumb, c.created_at,
            p.source_name AS project_name
       FROM clips c JOIN projects p ON p.id = c.project_id
      WHERE p.user_id = ? ORDER BY c.created_at DESC LIMIT ?`,
    [userId, limit]
  );
  return rows.map((r) => ({
    projectId: r.project_id,
    clipKey: r.clip_key,
    title: r.title,
    score: r.score != null ? Number(r.score) : null,
    duration: r.duration_s != null ? Number(r.duration_s) : null,
    aspect: r.aspect,
    hasThumb: !!r.has_thumb,
    projectName: r.project_name,
    createdAt: Number(r.created_at),
  }));
}

// ---- Users ------------------------------------------------------------------
export async function createUser(u) {
  if (!enabled) return null;
  const now = Date.now();
  await pool.query(
    `INSERT INTO users (id, email, name, password_hash, google_id, role, plan, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [u.id, u.email, u.name || null, u.passwordHash || null, u.googleId || null,
     u.role || "user", u.plan || "free", "active", now, now]
  );
  return getUserById(u.id);
}

export async function getUserByEmail(email) {
  if (!enabled) return null;
  const [[row]] = await pool.query(`SELECT * FROM users WHERE email=?`, [email]);
  return row || null;
}
export async function getUserById(id) {
  if (!enabled) return null;
  const [[row]] = await pool.query(`SELECT * FROM users WHERE id=?`, [id]);
  return row || null;
}
export async function getUserByGoogleId(gid) {
  if (!enabled) return null;
  const [[row]] = await pool.query(`SELECT * FROM users WHERE google_id=?`, [gid]);
  return row || null;
}
export async function countUsers() {
  if (!enabled) return 0;
  const [[{ c }]] = await pool.query(`SELECT COUNT(*) AS c FROM users`);
  return c;
}
export async function listUsers(limit = 200) {
  if (!enabled) return [];
  const [rows] = await pool.query(
    `SELECT u.*, (SELECT COUNT(*) FROM projects p WHERE p.user_id=u.id) AS n_projects
       FROM users u ORDER BY u.created_at DESC LIMIT ?`, [limit]
  );
  return rows;
}
export async function updateUserFields(id, fields) {
  if (!enabled) return null;
  const allowed = ["role", "plan", "status", "name", "password_hash", "google_id"];
  const sets = [], vals = [];
  for (const k of allowed) {
    if (k in fields) { sets.push(`${k}=?`); vals.push(fields[k]); }
  }
  if (!sets.length) return getUserById(id);
  sets.push("updated_at=?"); vals.push(Date.now());
  vals.push(id);
  await pool.query(`UPDATE users SET ${sets.join(", ")} WHERE id=?`, vals);
  return getUserById(id);
}

// ---- Brand profiles (caption/brand presets) ---------------------------------
function rowToBrand(r) {
  return { id: r.id, name: r.name, config: typeof r.config === "string" ? JSON.parse(r.config) : r.config, createdAt: Number(r.created_at) };
}
export async function listBrandProfiles(userId) {
  if (!enabled) return [];
  const [rows] = await pool.query(`SELECT * FROM brand_profiles WHERE user_id=? ORDER BY created_at DESC`, [userId]);
  return rows.map(rowToBrand);
}
export async function createBrandProfile({ id, userId, name, config }) {
  if (!enabled) return null;
  await pool.query(
    `INSERT INTO brand_profiles (id, user_id, name, config, created_at) VALUES (?,?,?,?,?)`,
    [id, userId, name, JSON.stringify(config), Date.now()]
  );
  const [[row]] = await pool.query(`SELECT * FROM brand_profiles WHERE id=?`, [id]);
  return rowToBrand(row);
}
export async function deleteBrandProfile(id, userId) {
  if (!enabled) return false;
  const [r] = await pool.query(`DELETE FROM brand_profiles WHERE id=? AND user_id=?`, [id, userId]);
  return r.affectedRows > 0;
}

// ---- Social accounts (connected platforms; tokens encrypted at rest) --------
const safeAccount = (r) => ({
  id: r.id, platform: r.platform, accountName: r.account_name,
  accountRef: r.account_ref, expiresAt: r.expires_at ? Number(r.expires_at) : null,
  createdAt: Number(r.created_at),
});

export async function upsertSocialAccount(a) {
  if (!enabled) return null;
  const now = Date.now();
  await pool.query(
    `INSERT INTO social_accounts (id, user_id, platform, account_name, account_ref, access_token, refresh_token, expires_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE account_name=VALUES(account_name), account_ref=VALUES(account_ref),
       access_token=VALUES(access_token), refresh_token=VALUES(refresh_token), expires_at=VALUES(expires_at)`,
    [a.id, a.userId, a.platform, a.accountName || null, a.accountRef || null,
     encrypt(a.accessToken), encrypt(a.refreshToken), a.expiresAt || null, now]
  );
  const [[row]] = await pool.query(`SELECT * FROM social_accounts WHERE user_id=? AND platform=?`, [a.userId, a.platform]);
  return safeAccount(row);
}
export async function listSocialAccounts(userId) {
  if (!enabled) return [];
  const [rows] = await pool.query(`SELECT * FROM social_accounts WHERE user_id=? ORDER BY created_at DESC`, [userId]);
  return rows.map(safeAccount);
}
export async function getSocialAccountWithTokens(userId, platform) {
  if (!enabled) return null;
  const [[r]] = await pool.query(`SELECT * FROM social_accounts WHERE user_id=? AND platform=?`, [userId, platform]);
  if (!r) return null;
  return { ...safeAccount(r), accessToken: decrypt(r.access_token), refreshToken: decrypt(r.refresh_token) };
}
export async function deleteSocialAccount(id, userId) {
  if (!enabled) return false;
  const [r] = await pool.query(`DELETE FROM social_accounts WHERE id=? AND user_id=?`, [id, userId]);
  return r.affectedRows > 0;
}

// ---- Publishing jobs --------------------------------------------------------
const pubView = (r) => ({
  id: r.id, projectId: r.project_id, clipKey: r.clip_key, platform: r.platform,
  status: r.status, title: r.title, privacy: r.privacy,
  scheduledAt: r.scheduled_at ? Number(r.scheduled_at) : null,
  resultUrl: r.result_url, error: r.error, createdAt: Number(r.created_at),
});

export async function createPublishingJob(j) {
  if (!enabled) return null;
  const now = Date.now();
  await pool.query(
    `INSERT INTO publishing_jobs (id, user_id, project_id, clip_key, platform, status, title, description, privacy, scheduled_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [j.id, j.userId, j.projectId, j.clipKey, j.platform, j.status, j.title || null,
     j.description || null, j.privacy || "private", j.scheduledAt || null, now, now]
  );
  const [[row]] = await pool.query(`SELECT * FROM publishing_jobs WHERE id=?`, [j.id]);
  return pubView(row);
}
export async function listPublishingJobs(userId) {
  if (!enabled) return [];
  const [rows] = await pool.query(`SELECT * FROM publishing_jobs WHERE user_id=? ORDER BY created_at DESC LIMIT 100`, [userId]);
  return rows.map(pubView);
}
export async function getPublishingJobRaw(id) {
  if (!enabled) return null;
  const [[r]] = await pool.query(`SELECT * FROM publishing_jobs WHERE id=?`, [id]);
  return r || null;
}
export async function duePublishingJobs(now) {
  if (!enabled) return [];
  const [rows] = await pool.query(
    `SELECT * FROM publishing_jobs WHERE status IN ('queued','scheduled') AND (scheduled_at IS NULL OR scheduled_at <= ?) LIMIT 5`, [now]
  );
  return rows;
}
export async function updatePublishingJob(id, fields) {
  if (!enabled) return;
  const map = { status: "status", resultUrl: "result_url", error: "error" };
  const sets = [], vals = [];
  for (const [k, col] of Object.entries(map)) {
    if (k in fields) { sets.push(`${col}=?`); vals.push(fields[k]); }
  }
  if (!sets.length) return;
  sets.push("updated_at=?"); vals.push(Date.now());
  vals.push(id);
  await pool.query(`UPDATE publishing_jobs SET ${sets.join(", ")} WHERE id=?`, vals);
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

export async function loadRecent(limit = 50, userId = null) {
  if (!enabled) return [];
  try {
    const where = userId ? `WHERE user_id = ?` : ``;
    const params = userId ? [userId, limit] : [limit];
    const [rows] = await pool.query(
      `SELECT id, status, source_name, n_clips, created_at
         FROM projects ${where} ORDER BY created_at DESC LIMIT ?`, params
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
    userId: row.user_id || null,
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
