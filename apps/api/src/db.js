// MySQL: the system of record for users, sessions, platform settings,
// connected social accounts and publish jobs (and a mirror of project/clip
// history). Required: the server refuses to start without it, because a
// multi-user product cannot silently fall back to per-process memory.
//
// Schema is created and migrated automatically on startup (idempotent).
import mysql from "mysql2/promise";

import { STAGES } from "./progress.js";

let pool = null;

function readConfig() {
  if (process.env.MYSQL_URL) return { url: process.env.MYSQL_URL };
  return {
    host: process.env.MYSQL_HOST || "127.0.0.1",
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || "root",
    password: process.env.MYSQL_PASSWORD || "",
    database: process.env.MYSQL_DATABASE || "reelforge",
  };
}

export const dbEnabled = () => !!pool;

export async function q(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

export async function qOne(sql, params = []) {
  const rows = await q(sql, params);
  return rows[0] || null;
}

export async function transaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}

export async function initDb() {
  const cfg = readConfig();
  if (cfg.url) {
    pool = mysql.createPool({ uri: cfg.url, connectionLimit: 10, charset: "utf8mb4" });
  } else {
    const boot = await mysql.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password });
    await boot.query(`CREATE DATABASE IF NOT EXISTS \`${cfg.database.replace(/`/g, "")}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await boot.end();
    pool = mysql.createPool({ ...cfg, waitForConnections: true, connectionLimit: 10, charset: "utf8mb4" });
  }
  await ensureSchema();
  console.log("[db] MySQL connected, schema up to date");
}

export async function closeDb() {
  if (pool) await pool.end().catch(() => {});
  pool = null;
}

async function columnExists(table, column) {
  const r = await qOne(
    `SELECT COUNT(*) n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return r && Number(r.n) > 0;
}

async function indexExists(table, index) {
  const r = await qOne(
    `SELECT COUNT(*) n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index],
  );
  return r && Number(r.n) > 0;
}

async function ensureSchema() {
  // Users: merged model (roles/plans/status/credits/Google from the dashboard
  // branch + server-side sessions). password_hash is NULL for Google-only users.
  await q(`
    CREATE TABLE IF NOT EXISTS users (
      id            VARCHAR(32)  NOT NULL PRIMARY KEY,
      email         VARCHAR(255) NOT NULL,
      name          VARCHAR(120) NULL,
      password_hash VARCHAR(255) NULL,
      google_id     VARCHAR(64)  NULL,
      role          ENUM('superadmin','staff','user') NOT NULL DEFAULT 'user',
      plan          ENUM('free','creator','pro')      NOT NULL DEFAULT 'free',
      status        ENUM('active','suspended')        NOT NULL DEFAULT 'active',
      credits       INT          NOT NULL DEFAULT 50,
      desktop_credits INT         NOT NULL DEFAULT 100,
      created_at    BIGINT       NOT NULL,
      updated_at    BIGINT       NOT NULL,
      last_login_at BIGINT       NULL,
      UNIQUE KEY uq_email (email),
      UNIQUE KEY uq_google (google_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // Upgrade a users table created by an older build.
  for (const [col, ddl] of [
    ["google_id", "ADD COLUMN google_id VARCHAR(64) NULL, ADD UNIQUE KEY uq_google (google_id)"],
    ["plan", "ADD COLUMN plan ENUM('free','creator','pro') NOT NULL DEFAULT 'free'"],
    ["status", "ADD COLUMN status ENUM('active','suspended') NOT NULL DEFAULT 'active'"],
    ["credits", "ADD COLUMN credits INT NOT NULL DEFAULT 50"],
    ["last_login_at", "ADD COLUMN last_login_at BIGINT NULL"],
  ]) {
    if (!(await columnExists("users", col))) await q(`ALTER TABLE users ${ddl}`);
  }
  if (!(await columnExists("users", "desktop_credits"))) {
    await q(`ALTER TABLE users ADD COLUMN desktop_credits INT NOT NULL DEFAULT 100`);
    await q(`UPDATE users SET desktop_credits = CASE plan WHEN 'creator' THEN 2000 WHEN 'pro' THEN 4000 ELSE 100 END`);
  }
  await q(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash  CHAR(64)     NOT NULL PRIMARY KEY,
      user_id     VARCHAR(32)  NOT NULL,
      created_at  BIGINT       NOT NULL,
      expires_at  BIGINT       NOT NULL,
      last_seen_at BIGINT      NOT NULL,
      user_agent  VARCHAR(255) NULL,
      ip          VARCHAR(64)  NULL,
      INDEX idx_user (user_id),
      INDEX idx_expires (expires_at),
      CONSTRAINT fk_session_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS desktop_auth_codes (
      code_hash CHAR(64) NOT NULL PRIMARY KEY,
      user_id VARCHAR(32) NOT NULL,
      challenge CHAR(43) NOT NULL,
      state VARCHAR(128) NOT NULL,
      expires_at BIGINT NOT NULL,
      used_at BIGINT NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_desktop_auth_expiry (expires_at),
      CONSTRAINT fk_desktop_code_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS desktop_tokens (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      user_id VARCHAR(32) NOT NULL,
      family_id CHAR(32) NOT NULL,
      kind ENUM('access','refresh') NOT NULL,
      expires_at BIGINT NOT NULL,
      revoked_at BIGINT NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_desktop_token_family (family_id),
      INDEX idx_desktop_token_user (user_id),
      INDEX idx_desktop_token_expiry (expires_at),
      CONSTRAINT fk_desktop_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS desktop_job_tickets (
      id CHAR(32) NOT NULL PRIMARY KEY,
      user_id VARCHAR(32) NOT NULL,
      project_id VARCHAR(32) NOT NULL,
      request_id VARCHAR(64) NOT NULL,
      model VARCHAR(16) NOT NULL DEFAULT 'base',
      overlays TINYINT(1) NOT NULL DEFAULT 0,
      reserved_credits INT NOT NULL,
      billed_credits INT NULL,
      status ENUM('reserved','started','settled','released') NOT NULL DEFAULT 'reserved',
      expires_at BIGINT NOT NULL,
      created_at BIGINT NOT NULL,
      started_at BIGINT NULL,
      settled_at BIGINT NULL,
      UNIQUE KEY uq_desktop_ticket_request (user_id, request_id),
      INDEX idx_desktop_ticket_user (user_id, created_at),
      INDEX idx_desktop_ticket_expiry (status, expires_at),
      CONSTRAINT fk_desktop_ticket_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // Upgrade ticket tables created by early desktop builds. Add the idempotency
  // key before later code queries it, and give old rows stable unique values.
  if (!(await columnExists("desktop_job_tickets", "request_id"))) {
    await q(`ALTER TABLE desktop_job_tickets ADD COLUMN request_id VARCHAR(64) NULL AFTER project_id`);
    await q(`UPDATE desktop_job_tickets SET request_id = CONCAT('legacy-', id) WHERE request_id IS NULL OR request_id = ''`);
  } else {
    await q(`UPDATE desktop_job_tickets SET request_id = CONCAT('legacy-', id) WHERE request_id IS NULL OR request_id = ''`);
  }
  await q(`ALTER TABLE desktop_job_tickets MODIFY request_id VARCHAR(64) NOT NULL`);
  if (!(await indexExists("desktop_job_tickets", "uq_desktop_ticket_request"))) {
    await q(`ALTER TABLE desktop_job_tickets ADD UNIQUE KEY uq_desktop_ticket_request (user_id, request_id)`);
  }
  await q(`
    CREATE TABLE IF NOT EXISTS desktop_credit_transactions (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(32) NOT NULL,
      ticket_id CHAR(32) NULL,
      amount INT NOT NULL,
      reason VARCHAR(40) NOT NULL,
      balance_after INT NOT NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_desktop_credit_user_time (user_id, created_at),
      CONSTRAINT fk_desktop_credit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  if (!(await columnExists("desktop_job_tickets", "started_at"))) {
    await q(`ALTER TABLE desktop_job_tickets ADD COLUMN started_at BIGINT NULL AFTER created_at`);
  }
  if (!(await columnExists("desktop_job_tickets", "model"))) await q(`ALTER TABLE desktop_job_tickets ADD COLUMN model VARCHAR(16) NOT NULL DEFAULT 'base' AFTER request_id`);
  if (!(await columnExists("desktop_job_tickets", "overlays"))) await q(`ALTER TABLE desktop_job_tickets ADD COLUMN overlays TINYINT(1) NOT NULL DEFAULT 0 AFTER model`);
  await q(`ALTER TABLE desktop_job_tickets MODIFY status ENUM('reserved','started','settled','released') NOT NULL DEFAULT 'reserved'`);
  await q(`
    CREATE TABLE IF NOT EXISTS waitlist (
      id               BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
      email            VARCHAR(255) NOT NULL,
      name             VARCHAR(120) NULL,
      source           VARCHAR(80)  NULL,
      consent_at       BIGINT       NOT NULL,
      created_at       BIGINT       NOT NULL,
      status           ENUM('waiting','contacted','invited','converted','unsubscribed') NOT NULL DEFAULT 'waiting',
      notes            TEXT         NULL,
      last_contacted_at BIGINT      NULL,
      updated_at       BIGINT       NULL,
      updated_by       VARCHAR(32)  NULL,
      user_id          VARCHAR(32)  NULL,
      bonus_granted_at BIGINT       NULL,
      UNIQUE KEY uq_waitlist_email (email),
      INDEX idx_waitlist_created (created_at),
      INDEX idx_waitlist_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  for (const [col, ddl] of [
    ["status", "ADD COLUMN status ENUM('waiting','contacted','invited','converted','unsubscribed') NOT NULL DEFAULT 'waiting'"],
    ["notes", "ADD COLUMN notes TEXT NULL"],
    ["last_contacted_at", "ADD COLUMN last_contacted_at BIGINT NULL"],
    ["updated_at", "ADD COLUMN updated_at BIGINT NULL"],
    ["updated_by", "ADD COLUMN updated_by VARCHAR(32) NULL"],
  ]) {
    if (!(await columnExists("waitlist", col))) await q(`ALTER TABLE waitlist ${ddl}`);
  }
  await q(`
    CREATE TABLE IF NOT EXISTS product_events (
      id          BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
      event_name  VARCHAR(32)  NOT NULL,
      page_path   VARCHAR(255) NOT NULL,
      event_label VARCHAR(120) NULL,
      visitor_id  CHAR(36)     NULL,
      user_id     VARCHAR(32)  NULL,
      source      VARCHAR(80)  NULL,
      campaign    VARCHAR(100) NULL,
      surface     ENUM('web','desktop') NOT NULL DEFAULT 'web',
      created_at  BIGINT       NOT NULL,
      INDEX idx_event_time (event_name, created_at),
      INDEX idx_page_time (page_path, created_at),
      INDEX idx_visitor_time (visitor_id, created_at),
      INDEX idx_user_time (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  if (!(await columnExists("product_events", "surface"))) {
    await q(`ALTER TABLE product_events ADD COLUMN surface ENUM('web','desktop') NOT NULL DEFAULT 'web' AFTER campaign`);
  }
  await q(`
    CREATE TABLE IF NOT EXISTS settings (
      name        VARCHAR(80)  NOT NULL PRIMARY KEY,
      value_enc   TEXT         NOT NULL,
      updated_at  BIGINT       NOT NULL,
      updated_by  VARCHAR(32)  NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS user_ai_keys (
      user_id       VARCHAR(32) NOT NULL PRIMARY KEY,
      anthropic_enc TEXT NULL,
      gemini_enc    TEXT NULL,
      preferred     ENUM('anthropic','gemini') NOT NULL DEFAULT 'anthropic',
      updated_at    BIGINT NOT NULL,
      CONSTRAINT fk_user_ai_keys_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // Personal access tokens (AI assistants / scripts). Only a SHA-256 of the token is stored.
  await q(`
    CREATE TABLE IF NOT EXISTS api_tokens (
      id           VARCHAR(24)  NOT NULL PRIMARY KEY,
      user_id      VARCHAR(32)  NOT NULL,
      name         VARCHAR(60)  NOT NULL,
      token_hash   CHAR(64)     NOT NULL,
      hint         VARCHAR(12)  NOT NULL,
      created_at   BIGINT       NOT NULL,
      last_used_at BIGINT       NULL,
      revoked_at   BIGINT       NULL,
      UNIQUE KEY uq_api_token_hash (token_hash),
      INDEX idx_api_token_user (user_id),
      CONSTRAINT fk_api_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // ElevenLabs narrator key (personal only: RinDrow never supplies one)
  if (!(await columnExists("user_ai_keys", "elevenlabs_enc"))) await q(`ALTER TABLE user_ai_keys ADD COLUMN elevenlabs_enc TEXT NULL AFTER gemini_enc`);
  // Credit ledger: one row per spend/grant, with the running balance. amount is
  // negative for a spend (processing a video), positive for a grant/refund.
  await q(`
    CREATE TABLE IF NOT EXISTS credit_transactions (
      id            BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id       VARCHAR(32)  NOT NULL,
      project_id    VARCHAR(32)  NULL,
      amount        INT          NOT NULL,
      reason        VARCHAR(40)  NOT NULL,
      balance_after INT          NOT NULL,
      created_at    BIGINT       NOT NULL,
      INDEX idx_user_time (user_id, created_at),
      CONSTRAINT fk_credit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS social_accounts (
      id           VARCHAR(40)  NOT NULL PRIMARY KEY,
      owner_id     VARCHAR(32)  NOT NULL,
      platform     VARCHAR(16)  NOT NULL,
      external_id  VARCHAR(128) NOT NULL,
      name         VARCHAR(255) NOT NULL,
      handle       VARCHAR(255) NULL,
      avatar       TEXT         NULL,
      meta         JSON         NULL,
      capabilities JSON         NULL,
      tokens_enc   TEXT         NOT NULL,
      status       VARCHAR(16)  NOT NULL DEFAULT 'ok',
      status_message TEXT       NULL,
      created_at   BIGINT       NOT NULL,
      updated_at   BIGINT       NOT NULL,
      UNIQUE KEY uq_owner_remote (owner_id, platform, external_id),
      INDEX idx_owner (owner_id),
      CONSTRAINT fk_social_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS publish_jobs (
      id              VARCHAR(40)  NOT NULL PRIMARY KEY,
      owner_id        VARCHAR(32)  NOT NULL,
      project_id      VARCHAR(32)  NOT NULL,
      status          VARCHAR(24)  NOT NULL,
      next_attempt_at BIGINT       NULL,
      data            JSON         NOT NULL,
      created_at      BIGINT       NOT NULL,
      updated_at      BIGINT       NOT NULL,
      INDEX idx_owner (owner_id, created_at),
      INDEX idx_due (status, next_attempt_at),
      CONSTRAINT fk_job_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS brand_kits (
      id          VARCHAR(40)  NOT NULL PRIMARY KEY,
      owner_id    VARCHAR(32)  NOT NULL,
      name        VARCHAR(80)  NOT NULL,
      config      JSON         NOT NULL,
      is_default  TINYINT(1)   NOT NULL DEFAULT 0,
      created_at  BIGINT       NOT NULL,
      updated_at  BIGINT       NOT NULL,
      INDEX idx_owner (owner_id),
      CONSTRAINT fk_brand_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // Billing: Stripe customer link + processed webhook events (idempotency).
  if (!(await columnExists("users", "stripe_customer_id"))) {
    await q(`ALTER TABLE users ADD COLUMN stripe_customer_id VARCHAR(64) NULL, ADD INDEX idx_stripe (stripe_customer_id)`);
  }
  await q(`
    CREATE TABLE IF NOT EXISTS billing_events (
      id          VARCHAR(80)  NOT NULL PRIMARY KEY,
      type        VARCHAR(80)  NOT NULL,
      user_id     VARCHAR(32)  NULL,
      created_at  BIGINT       NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await q(`
    CREATE TABLE IF NOT EXISTS projects (
      id          VARCHAR(32)  NOT NULL PRIMARY KEY,
      owner_id    VARCHAR(32)  NULL,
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  if (!(await columnExists("projects", "owner_id"))) {
    await q(`ALTER TABLE projects ADD COLUMN owner_id VARCHAR(32) NULL AFTER id, ADD INDEX idx_owner (owner_id)`);
  }
  await q(`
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
      CONSTRAINT fk_clip_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// ---------------------------------------------------------------- project mirror
export async function persistProject(p) {
  if (!pool) return;
  try {
    await q(
      `INSERT INTO projects
         (id, owner_id, status, source_kind, source_name, options, stages, message, error, n_clips, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE
         owner_id=VALUES(owner_id), status=VALUES(status), stages=VALUES(stages), message=VALUES(message),
         error=VALUES(error), n_clips=VALUES(n_clips), updated_at=VALUES(updated_at)`,
      [
        p.id, p.ownerId || null, p.status, p.source.kind, p.source.title || p.source.name,
        JSON.stringify(p.options), JSON.stringify(p.stages),
        p.message || null, p.error || null, (p.clips || []).length,
        p.createdAt, p.updatedAt || Date.now(),
      ],
    );
  } catch (e) {
    console.warn(`[db] persistProject failed: ${e.message}`);
  }
}

export async function persistClips(id, clips) {
  if (!pool || !clips.length) return;
  try {
    const rows = clips.map((c) => [
      id, c.id, c.title || null, c.start ?? null, c.end ?? null,
      c.duration ?? null, c.score ?? null, c.aspect || null, c.hasThumb ? 1 : 0, Date.now(),
    ]);
    await pool.query(
      `INSERT INTO clips (project_id, clip_key, title, start_s, end_s, duration_s, score, aspect, has_thumb, created_at)
       VALUES ? ON DUPLICATE KEY UPDATE title=VALUES(title), score=VALUES(score), has_thumb=VALUES(has_thumb)`,
      [rows],
    );
  } catch (e) {
    console.warn(`[db] persistClips failed: ${e.message}`);
  }
}

export async function deleteProjectRow(id) {
  if (!pool) return;
  await q(`DELETE FROM projects WHERE id = ?`, [id]).catch(() => {});
}

// Rebuild a store-shaped project (for GET when it isn't in the live store).
export async function loadProject(id) {
  if (!pool) return null;
  try {
    const row = await qOne(`SELECT * FROM projects WHERE id = ?`, [id]);
    if (!row) return null;
    const clipRows = await q(`SELECT * FROM clips WHERE project_id = ? ORDER BY score DESC`, [id]);
    return rowToProject(row, clipRows);
  } catch (e) {
    console.warn(`[db] loadProject failed: ${e.message}`);
    return null;
  }
}

function asJson(v) {
  return typeof v === "string" ? JSON.parse(v) : v || {};
}

function rowToProject(row, clipRows) {
  const stages = asJson(row.stages);
  return {
    id: row.id,
    ownerId: row.owner_id || null,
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
