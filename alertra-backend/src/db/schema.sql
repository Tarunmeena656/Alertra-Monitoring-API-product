-- ============================================================
--  ALERTRA — PostgreSQL Schema
--  Run: psql -d alertra -f schema.sql
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── USERS ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        VARCHAR(100) NOT NULL,
  email       VARCHAR(255) UNIQUE NOT NULL,
  password    VARCHAR(255) NOT NULL,
  plan        VARCHAR(20) DEFAULT 'starter' CHECK (plan IN ('starter','growth','pro')),
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── ENDPOINTS ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS endpoints (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              VARCHAR(100),
  url               TEXT NOT NULL,
  method            VARCHAR(10) DEFAULT 'GET' CHECK (method IN ('GET','POST','PUT','PATCH','DELETE','HEAD')),
  headers           JSONB DEFAULT '{}',
  body              TEXT,
  interval_seconds  INTEGER DEFAULT 60 CHECK (interval_seconds >= 30),
  threshold_ms      INTEGER DEFAULT 500,
  timeout_ms        INTEGER DEFAULT 10000,
  is_active         BOOLEAN DEFAULT TRUE,
  -- advanced check assertions (all optional)
  expected_status   INTEGER,          -- require an exact HTTP status code
  assert_contains    TEXT,            -- response body must contain this substring
  assert_json_path   TEXT,            -- dot-path into JSON body, e.g. "data.status"
  assert_json_equals TEXT,            -- expected value at that path (string compare)
  ssl_expires_at     TIMESTAMPTZ,     -- TLS certificate expiry (https endpoints)
  tag                VARCHAR(60),     -- optional grouping label (project/service)
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- ── CHECKS (time-series) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS checks (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  endpoint_id   UUID NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  status        VARCHAR(10) CHECK (status IN ('up','down','timeout','error')),
  response_ms   INTEGER,
  status_code   INTEGER,
  error_message TEXT,
  checked_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Index for fast time-series queries
CREATE INDEX IF NOT EXISTS idx_checks_endpoint_time ON checks(endpoint_id, checked_at DESC);

-- ── BASELINES ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS baselines (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  endpoint_id    UUID NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE UNIQUE,
  avg_ms         FLOAT,
  p50_ms         FLOAT,
  p95_ms         FLOAT,
  p99_ms         FLOAT,
  sample_count   INTEGER DEFAULT 0,
  calculated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── ALERTS ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS alerts (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  endpoint_id  UUID NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type         VARCHAR(30) CHECK (type IN ('down','slow','regression','anomaly','recovery','ssl','heartbeat')),
  severity     VARCHAR(10) DEFAULT 'warning' CHECK (severity IN ('info','warning','critical')),
  message      TEXT NOT NULL,
  metadata     JSONB DEFAULT '{}',
  acknowledged_at TIMESTAMPTZ,
  acknowledged_by VARCHAR(120),
  escalated_at    TIMESTAMPTZ,
  resolved_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ── NOTIFICATION SETTINGS ────────────────────────────────────
CREATE TABLE IF NOT EXISTS notification_settings (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE UNIQUE,
  email_enabled  BOOLEAN DEFAULT TRUE,
  slack_webhook  TEXT,
  slack_enabled  BOOLEAN DEFAULT FALSE,
  discord_webhook TEXT,
  discord_enabled BOOLEAN DEFAULT FALSE,
  webhook_url     TEXT,            -- generic outgoing webhook (POST alert JSON)
  webhook_enabled BOOLEAN DEFAULT FALSE,
  pagerduty_key  TEXT,
  quiet_hours_start  INTEGER, -- hour 0-23
  quiet_hours_end    INTEGER,
  escalation_minutes INTEGER, -- re-alert if a critical alert is unacked this long
  escalation_email   TEXT,    -- where the escalated alert goes
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ── HEARTBEATS (dead-man's-switch) ───────────────────────────
CREATE TABLE IF NOT EXISTS heartbeats (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            VARCHAR(100) NOT NULL,
  token           VARCHAR(40) UNIQUE NOT NULL,   -- ping URL secret
  period_seconds  INTEGER NOT NULL DEFAULT 3600 CHECK (period_seconds >= 60),
  grace_seconds   INTEGER NOT NULL DEFAULT 300,
  last_ping_at    TIMESTAMPTZ,
  status          VARCHAR(10) NOT NULL DEFAULT 'new' CHECK (status IN ('new','up','down')),
  is_active       BOOLEAN DEFAULT TRUE,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_hb_user ON heartbeats(user_id);

-- ── PUBLIC STATUS-PAGE SUBSCRIBERS ───────────────────────────
CREATE TABLE IF NOT EXISTS status_subscribers (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email       VARCHAR(255) NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, email)
);

-- ── MAINTENANCE WINDOWS ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS maintenance_windows (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint_id UUID REFERENCES endpoints(id) ON DELETE CASCADE,  -- NULL = all endpoints
  reason      TEXT,
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mw_user_time ON maintenance_windows(user_id, starts_at, ends_at);

-- ── DEPLOY MARKERS ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS deploys (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service      VARCHAR(100),
  version      VARCHAR(100),
  deployed_by  VARCHAR(100),
  deployed_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── AUTO UPDATE updated_at ───────────────────────────────────
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at    BEFORE UPDATE ON users    FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER endpoints_updated_at BEFORE UPDATE ON endpoints FOR EACH ROW EXECUTE FUNCTION update_updated_at();
