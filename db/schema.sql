-- ============================================================================
-- ReelForge — full product database schema (MySQL 8+)
--
-- Import this to provision the whole database at once:
--     mysql -u root -p < db/schema.sql
-- or in a client, run against a database named `reelforge`.
--
-- The API also auto-creates the tables it actively uses (users, projects,
-- clips, brand_profiles, social_accounts, publishing_jobs) with identical
-- definitions, so importing this first is safe and simply adds the
-- forward-looking tables (credits, subscriptions, analytics, audit, workspaces).
--
-- Conventions: InnoDB, utf8mb4, VARCHAR(32) nanoid ids for app rows, epoch-ms
-- BIGINT timestamps, JSON columns for flexible payloads.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS reelforge CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE reelforge;

SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------------
-- users — accounts, roles, plan, credits
-- ---------------------------------------------------------------------------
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- projects — one source video + its derived work (owned by a user)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS projects (
  id          VARCHAR(32)  NOT NULL PRIMARY KEY,
  user_id     VARCHAR(32)  NULL,
  status      VARCHAR(16)  NOT NULL,          -- queued|running|done|error
  source_kind VARCHAR(16)  NOT NULL,          -- upload|url
  source_name TEXT,
  options     JSON,                           -- aspect, captionStyle, model, n, caption, language, denoise, trimSilence
  stages      JSON,                           -- { ingest, transcribe, analyze, select, render }
  message     TEXT,
  error       TEXT,
  n_clips     INT          NOT NULL DEFAULT 0,
  created_at  BIGINT       NOT NULL,
  updated_at  BIGINT       NOT NULL,
  INDEX idx_created (created_at),
  INDEX idx_user (user_id),
  CONSTRAINT fk_project_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- clips — rendered output per project
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clips (
  id          BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id  VARCHAR(32)  NOT NULL,
  clip_key    VARCHAR(16)  NOT NULL,          -- e.g. clip_01
  title       TEXT,
  start_s     DECIMAL(10,3),
  end_s       DECIMAL(10,3),
  duration_s  DECIMAL(10,3),
  score       DECIMAL(6,4),                   -- virality score 0..1
  aspect      VARCHAR(8),
  has_thumb   TINYINT(1)   NOT NULL DEFAULT 0,
  created_at  BIGINT       NOT NULL,
  UNIQUE KEY uq_clip (project_id, clip_key),
  INDEX idx_project (project_id),
  CONSTRAINT fk_clip_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- brand_profiles — saved caption/brand presets
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS brand_profiles (
  id         VARCHAR(32)  NOT NULL PRIMARY KEY,
  user_id    VARCHAR(32)  NOT NULL,
  name       VARCHAR(120) NOT NULL,
  config     JSON         NOT NULL,           -- preset, font, position, size, textColor, outlineColor, uppercase
  created_at BIGINT       NOT NULL,
  INDEX idx_user (user_id),
  CONSTRAINT fk_brand_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- social_accounts — connected platforms (OAuth tokens encrypted at rest)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS social_accounts (
  id            VARCHAR(32)  NOT NULL PRIMARY KEY,
  user_id       VARCHAR(32)  NOT NULL,
  platform      VARCHAR(24)  NOT NULL,        -- youtube|tiktok|instagram|facebook
  account_name  VARCHAR(255),
  account_ref   VARCHAR(255),                 -- channel/page id
  access_token  TEXT,                         -- AES-256-GCM encrypted
  refresh_token TEXT,                         -- AES-256-GCM encrypted
  expires_at    BIGINT,
  created_at    BIGINT       NOT NULL,
  UNIQUE KEY uq_user_platform (user_id, platform),
  INDEX idx_user (user_id),
  CONSTRAINT fk_social_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- publishing_jobs — publish/schedule a clip to a platform
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS publishing_jobs (
  id           VARCHAR(32)  NOT NULL PRIMARY KEY,
  user_id      VARCHAR(32)  NOT NULL,
  project_id   VARCHAR(32)  NOT NULL,
  clip_key     VARCHAR(16)  NOT NULL,
  platform     VARCHAR(24)  NOT NULL,
  status       VARCHAR(16)  NOT NULL,         -- scheduled|queued|publishing|done|failed
  title        TEXT,
  description  TEXT,
  privacy      VARCHAR(16),                   -- private|unlisted|public
  scheduled_at BIGINT,
  result_url   TEXT,
  error        TEXT,
  created_at   BIGINT       NOT NULL,
  updated_at   BIGINT       NOT NULL,
  INDEX idx_user (user_id),
  INDEX idx_due (status, scheduled_at),
  CONSTRAINT fk_pub_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ===========================================================================
-- FORWARD TABLES — provisioned and ready; wired into the app in later phases.
-- ===========================================================================

-- Subscriptions / billing (mock now, Stripe-ready).
CREATE TABLE IF NOT EXISTS subscriptions (
  id           VARCHAR(32)  NOT NULL PRIMARY KEY,
  user_id      VARCHAR(32)  NOT NULL,
  plan         ENUM('free','creator','pro') NOT NULL DEFAULT 'free',
  status       ENUM('active','canceled','past_due') NOT NULL DEFAULT 'active',
  provider     VARCHAR(24),                   -- 'mock' | 'stripe'
  provider_ref VARCHAR(255),                  -- stripe subscription id
  current_period_end BIGINT,
  created_at   BIGINT       NOT NULL,
  updated_at   BIGINT       NOT NULL,
  INDEX idx_user (user_id),
  CONSTRAINT fk_sub_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Credit ledger (every grant/spend, with running balance).
CREATE TABLE IF NOT EXISTS credit_transactions (
  id            BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id       VARCHAR(32)  NOT NULL,
  delta         INT          NOT NULL,         -- + grant, - spend
  reason        VARCHAR(64),                   -- 'signup'|'render'|'publish'|'topup'|'plan'
  balance_after INT,
  project_id    VARCHAR(32),
  created_at    BIGINT       NOT NULL,
  INDEX idx_user (user_id, created_at),
  CONSTRAINT fk_credit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Published post history (per successful publish; richer than the job row).
CREATE TABLE IF NOT EXISTS published_posts (
  id          VARCHAR(32)  NOT NULL PRIMARY KEY,
  user_id     VARCHAR(32)  NOT NULL,
  job_id      VARCHAR(32),
  project_id  VARCHAR(32),
  clip_key    VARCHAR(16),
  platform    VARCHAR(24)  NOT NULL,
  post_ref    VARCHAR(255),                   -- platform video/post id
  url         TEXT,
  posted_at   BIGINT,
  INDEX idx_user (user_id),
  CONSTRAINT fk_post_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Analytics snapshots (views/retention etc. pulled from platforms).
CREATE TABLE IF NOT EXISTS analytics_snapshots (
  id          BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(32)  NOT NULL,
  post_id     VARCHAR(32),
  platform    VARCHAR(24),
  metrics     JSON,                           -- { views, likes, comments, retention, ... }
  captured_at BIGINT       NOT NULL,
  INDEX idx_user (user_id, captured_at),
  CONSTRAINT fk_an_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Audit log (important account/admin actions).
CREATE TABLE IF NOT EXISTS audit_logs (
  id         BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_id   VARCHAR(32),
  action     VARCHAR(64)  NOT NULL,
  target     VARCHAR(255),
  detail     JSON,
  created_at BIGINT       NOT NULL,
  INDEX idx_actor (actor_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Team workspaces (multi-tenant / agency; forward).
CREATE TABLE IF NOT EXISTS workspaces (
  id          VARCHAR(32)  NOT NULL PRIMARY KEY,
  owner_id    VARCHAR(32)  NOT NULL,
  name        VARCHAR(160) NOT NULL,
  plan        ENUM('free','creator','pro') NOT NULL DEFAULT 'free',
  created_at  BIGINT       NOT NULL,
  INDEX idx_owner (owner_id),
  CONSTRAINT fk_ws_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id VARCHAR(32) NOT NULL,
  user_id      VARCHAR(32) NOT NULL,
  member_role  ENUM('owner','admin','editor','viewer') NOT NULL DEFAULT 'editor',
  created_at   BIGINT      NOT NULL,
  PRIMARY KEY (workspace_id, user_id),
  CONSTRAINT fk_wm_ws FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  CONSTRAINT fk_wm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;
