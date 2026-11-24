-- API persistence schema (MySQL). Created automatically on startup by src/db.js
-- when MySQL is configured; this file is for reference / manual setup.
--
-- This is the web app's job/clip history. The engine's full data model lives in
-- /db/schema.sql (projects, media_assets, transcripts, clips, edit_plans, ...);
-- these two converge as the persistence layer grows.

CREATE DATABASE IF NOT EXISTS reelforge CHARACTER SET utf8mb4;
USE reelforge;

CREATE TABLE IF NOT EXISTS projects (
  id          VARCHAR(32)  NOT NULL PRIMARY KEY,
  status      VARCHAR(16)  NOT NULL,          -- queued | running | done | error
  source_kind VARCHAR(16)  NOT NULL,          -- upload | url
  source_name TEXT,
  options     JSON,                           -- { aspect, captionStyle, model, n }
  stages      JSON,                           -- { ingest, transcribe, analyze, select, render }
  message     TEXT,
  error       TEXT,
  n_clips     INT          NOT NULL DEFAULT 0,
  created_at  BIGINT       NOT NULL,          -- epoch ms
  updated_at  BIGINT       NOT NULL,
  INDEX idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS clips (
  id          BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id  VARCHAR(32)  NOT NULL,
  clip_key    VARCHAR(16)  NOT NULL,          -- e.g. clip_01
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
