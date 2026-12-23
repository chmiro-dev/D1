PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;

-- 1. Stream Watermarks Table
CREATE TABLE IF NOT EXISTS watermarks (
  source TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('ingest', 'normalize', 'analytics')),
  cursor_kind TEXT NOT NULL DEFAULT 'none' CHECK (cursor_kind IN ('none', 'cursor', 'range', 'keyset')),
  cursor_value TEXT,
  byte_range_start INTEGER CHECK (byte_range_start IS NULL OR byte_range_start >= 0),
  byte_range_end_excl INTEGER CHECK (byte_range_end_excl IS NULL OR byte_range_end_excl >= 0),
  last_run_id TEXT,
  last_slice_id TEXT,
  last_raw_uri TEXT,
  last_raw_sha256 TEXT CHECK (last_raw_sha256 IS NULL OR length(last_raw_sha256) = 64),
  last_record_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_record_seq >= 0),
  lease_owner TEXT,
  lease_epoch INTEGER NOT NULL DEFAULT 0 CHECK (lease_epoch >= 0),
  lease_expires_at_utc TEXT,
  updated_at_utc TEXT NOT NULL,
  PRIMARY KEY (source, endpoint, stage),
  CHECK (
    (byte_range_start IS NULL AND byte_range_end_excl IS NULL)
    OR (
      byte_range_start IS NOT NULL
      AND byte_range_end_excl IS NOT NULL
      AND byte_range_end_excl > byte_range_start
    )
  )
);

-- 2. Runs Audit Table
CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  slice_id TEXT NOT NULL,
  source TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('ingest', 'normalize', 'analytics')),
  schema_version TEXT NOT NULL,
  raw_uri TEXT,
  raw_sha256 TEXT CHECK (raw_sha256 IS NULL OR length(raw_sha256) = 64),
  quarantine_uri TEXT,
  raw_count INTEGER NOT NULL CHECK (raw_count >= 0),
  valid_count INTEGER NOT NULL CHECK (valid_count >= 0),
  quarantined_count INTEGER NOT NULL CHECK (quarantined_count >= 0),
  uncompressed_bytes INTEGER CHECK (uncompressed_bytes IS NULL OR uncompressed_bytes >= 0),
  license_status TEXT NOT NULL DEFAULT 'unknown' CHECK (license_status IN ('verified', 'restricted', 'unknown')),
  retention_days INTEGER CHECK (retention_days IS NULL OR retention_days >= 1),
  contains_pii_or_phi INTEGER NOT NULL DEFAULT 0 CHECK (contains_pii_or_phi IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('ok', 'partial_quarantine', 'cooldown_deferred', 'failed')),
  started_at_utc TEXT NOT NULL,
  finished_at_utc TEXT,
  created_at_utc TEXT NOT NULL,
  CHECK (raw_count = valid_count + quarantined_count)
);

-- 3. Persistent Rate Limit State Table
CREATE TABLE IF NOT EXISTS rate_limit_state (
  source TEXT NOT NULL,
  host_key TEXT NOT NULL,
  current_rps REAL NOT NULL DEFAULT 1.0 CHECK (current_rps >= 0),
  max_rps REAL NOT NULL DEFAULT 2.0 CHECK (max_rps > 0),
  consecutive_clean INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_clean >= 0),
  cooldown_until_utc TEXT,
  last_status_code INTEGER,
  last_remaining_quota INTEGER,
  updated_at_utc TEXT NOT NULL,
  PRIMARY KEY (source, host_key)
);

-- Control Plane Indexes
CREATE INDEX IF NOT EXISTS idx_runs_source_endpoint_date ON runs (source, endpoint, created_at_utc DESC);
CREATE INDEX IF NOT EXISTS idx_runs_slice_status ON runs (slice_id, status, created_at_utc DESC);
CREATE INDEX IF NOT EXISTS idx_watermarks_last_run ON watermarks (last_run_id);
CREATE INDEX IF NOT EXISTS idx_rate_limit_cooldown ON rate_limit_state (cooldown_until_utc) WHERE cooldown_until_utc IS NOT NULL;
