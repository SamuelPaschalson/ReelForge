-- ReelForge — MySQL schema
-- Scope: tables needed to PERSIST engine output (the API layer that wraps the
-- Core Clip Engine). The engine itself runs from JSON sidecars and does NOT
-- require this DB. SaaS/multi-tenant tables are listed as forward-scope at the
-- bottom and are NOT created yet.
--
-- Conventions: InnoDB, utf8mb4, BIGINT UNSIGNED surrogate keys, JSON columns for
-- flexible AI/analysis payloads, created_at/updated_at on every table.
-- When the SaaS layer lands, add `workspace_id BIGINT UNSIGNED` + FK to every
-- customer-owned table below and scope all queries by it.

SET NAMES utf8mb4;
SET foreign_key_checks = 0;

-- ---------------------------------------------------------------------------
-- projects : one source video + all work derived from it
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS projects (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(255)    NOT NULL,
  status        ENUM('created','ingesting','analyzing','selecting','rendering','done','failed')
                                NOT NULL DEFAULT 'created',
  source_kind   ENUM('upload','url')     NOT NULL,
  source_url    TEXT            NULL,            -- original URL if source_kind='url'
  rights_attested TINYINT(1)    NOT NULL DEFAULT 0, -- user attested they may use the source
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- media_assets : original uploads AND generated clips (non-destructive: both kept)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS media_assets (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  kind          ENUM('source','clip','audio','thumbnail','subtitle') NOT NULL,
  storage_key   TEXT            NOT NULL,        -- local path now; R2/S3 key later
  mime_type     VARCHAR(100)    NULL,
  duration_s    DECIMAL(10,3)   NULL,
  width         INT UNSIGNED    NULL,
  height        INT UNSIGNED    NULL,
  fps           DECIMAL(6,3)    NULL,
  has_audio     TINYINT(1)      NULL,
  bytes         BIGINT UNSIGNED NULL,
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_media_project (project_id, kind),
  CONSTRAINT fk_media_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- transcripts : word/sentence level, computed ONCE and reused (cost control)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transcripts (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  source_asset_id BIGINT UNSIGNED NOT NULL,
  language      VARCHAR(16)     NULL,
  model         VARCHAR(64)     NULL,            -- e.g. 'faster-whisper/small'
  words         JSON            NOT NULL,        -- [{start,end,text}, ...]
  sentences     JSON            NOT NULL,        -- [{start,end,text}, ...]
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_transcript_source (source_asset_id),
  KEY idx_transcript_project (project_id),
  CONSTRAINT fk_transcript_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_transcript_asset   FOREIGN KEY (source_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- video_analysis : VAD segments, scene cuts, cached analysis
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS video_analysis (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  source_asset_id BIGINT UNSIGNED NOT NULL,
  speech_segments JSON          NOT NULL,        -- [{start,end}, ...]
  scene_cuts    JSON            NOT NULL,        -- [t0, t1, ...]
  extra         JSON            NULL,            -- future signals (emotion, topics...)
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_analysis_source (source_asset_id),
  KEY idx_analysis_project (project_id),
  CONSTRAINT fk_analysis_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_analysis_asset   FOREIGN KEY (source_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- clip_candidates : every suggested moment with its scores (before selection)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clip_candidates (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  start_s       DECIMAL(10,3)   NOT NULL,
  end_s         DECIMAL(10,3)   NOT NULL,
  transcript    MEDIUMTEXT      NULL,
  scores        JSON            NOT NULL,        -- {heuristic:{...}, llm:{...}, final}
  suggested_title TEXT          NULL,
  selected      TINYINT(1)      NOT NULL DEFAULT 0,
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_candidate_project (project_id, selected),
  CONSTRAINT fk_candidate_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- edit_plans : the NON-DESTRUCTIVE record (source + in/out + crop + captions...)
-- one per clip; re-rendering reads this, never the original edit history
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS edit_plans (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  candidate_id  BIGINT UNSIGNED NULL,
  plan          JSON            NOT NULL,        -- EditPlan (see SPEC §4/§6)
  version       INT UNSIGNED    NOT NULL DEFAULT 1,
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_plan_project (project_id),
  CONSTRAINT fk_plan_project   FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_plan_candidate FOREIGN KEY (candidate_id) REFERENCES clip_candidates(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- clips : the rendered output + QA result
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clips (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  edit_plan_id  BIGINT UNSIGNED NOT NULL,
  asset_id      BIGINT UNSIGNED NULL,            -- rendered mp4 in media_assets
  status        ENUM('planned','rendering','qa','ready','failed') NOT NULL DEFAULT 'planned',
  aspect        VARCHAR(8)      NOT NULL DEFAULT '9:16',
  qa_passed     TINYINT(1)      NULL,
  qa_report     JSON            NULL,            -- {black:false, has_audio:true, ...}
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_clip_project (project_id, status),
  CONSTRAINT fk_clip_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_clip_plan    FOREIGN KEY (edit_plan_id) REFERENCES edit_plans(id) ON DELETE CASCADE,
  CONSTRAINT fk_clip_asset   FOREIGN KEY (asset_id) REFERENCES media_assets(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- subtitle_styles : reusable caption presets (bold-center, lower-third, karaoke)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subtitle_styles (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(100)    NOT NULL,
  is_builtin    TINYINT(1)      NOT NULL DEFAULT 0,
  style         JSON            NOT NULL,        -- font, size, colors, position, animation
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- processing_jobs : observability — every stage, progress, failure, retries
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS processing_jobs (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  stage         ENUM('ingest','transcribe','analyze','select','plan','reframe','caption','render','qa')
                                NOT NULL,
  status        ENUM('queued','running','succeeded','failed','canceled') NOT NULL DEFAULT 'queued',
  progress      TINYINT UNSIGNED NOT NULL DEFAULT 0,   -- 0..100
  attempts      INT UNSIGNED    NOT NULL DEFAULT 0,
  error         TEXT            NULL,
  started_at    TIMESTAMP       NULL,
  finished_at   TIMESTAMP       NULL,
  created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_job_project (project_id, stage, status),
  CONSTRAINT fk_job_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET foreign_key_checks = 1;

-- ===========================================================================
-- FORWARD SCOPE (SaaS layer) — NOT created yet. Add when auth/billing/publishing
-- are built. Every table below gets `workspace_id` and all queries scope by it:
--
--   users, workspaces, workspace_members, subscriptions, credit_transactions,
--   brand_profiles, brand_templates, social_accounts (OAuth tokens ENCRYPTED AT
--   REST, keys outside the app DB), publishing_jobs, published_posts,
--   analytics_snapshots, audit_logs
--
-- At that point: ALTER the tables above to add workspace_id BIGINT UNSIGNED NOT
-- NULL + FK to workspaces(id), and index (workspace_id, ...) on each.
-- ===========================================================================
