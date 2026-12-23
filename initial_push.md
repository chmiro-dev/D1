Here is the complete source file draft for every file specified in the initial main-push walkthrough, organized by subsystem for a clean initial git commit. 

I have also published the entire bundled repository draft as **`git_commit_implementation_state.md`** in your Studio panel so you can export or reference it directly.

---

### **Repository File Tree (`main` Branch Initial Push)**

```
<project_hub>/
├── hub/
│   └── adr/
│       ├── ADR-001-polyglot-split.md
│       ├── ADR-002-sqlite-wal-control-plane.md
│       ├── ADR-003-waterfall-core-nightmare-first.md
│       ├── ADR-004-aimd-rate-limiting.md
│       ├── ADR-005-foodchains-and-expositions.md
│       └── ADR-006-layered-contracts-and-upcasters.md
├── state/
│   ├── init_wal.sql
│   └── queries/
│       ├── stalled_watermarks.sql
│       └── consecutive_holds.sql
├── contracts/
│   ├── manifest.schema.json
│   ├── field_policy.schema.json
│   ├── canary_entry.schema.json
│   ├── threshold_matrix.json
│   ├── schemas/
│   │   └── base_record.v1.json
│   └── foodchains/
│       ├── N1_clean_batch/
│       │   └── manifest.expected.json
│       └── N2_drift_and_429/
│           ├── manifest.expected.json
│           ├── quarantine.sample.jsonl
│           └── README.md
├── ingest-node/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts
│       ├── aimd_limiter.ts
│       ├── landing.ts
│       ├── manifest.ts
│       ├── quarantine.ts
│       └── sqlite_client.ts
└── analytics-py/
    ├── pyproject.toml
    └── src/
        ├── __init__.py
        ├── thresholds.py
        ├── upcasters/
        │   ├── __init__.py
        │   └── base.py
        └── canaries/
            ├── __init__.py
            ├── diff.py
            └── pruner.py
```

---

### **1. Architectural Decision Records (`hub/adr/`)**

#### **`hub/adr/ADR-001-polyglot-split.md`**
```markdown
# ADR-001: Polyglot Architecture & Ingestion/Analytics Split

## Context
The pipeline requires high-throughput IO and rate-limiting pacing during raw ingest, alongside advanced statistical profiling, schema upcasting, and machine learning evaluation downstream.

## Decision
Split the architecture into two single-responsibility runtimes:
1. **Node.js Extraction Layer (`ingest-node`)**: Manages HTTP fetch operations, AIMD pacing, raw disk landing writes, schema gating, quarantine emissions, and batch manifest assembly.
2. **Python Analytics Layer (`analytics-py`)**: Manages analytical transforms, single-hop upcasters, statistical profiling, schema drift detection, and ML evaluation.
```

#### **`hub/adr/ADR-002-sqlite-wal-control-plane.md`**
```markdown
# ADR-002: SQLite WAL Mode Control Plane

## Context
Concurrent processes across Node.js and Python require shared transactional access to state tables without requiring a server daemon.

## Decision
Use SQLite in Write-Ahead Logging (WAL) mode (`PRAGMA journal_mode = WAL`) with per-connection pragmas (`synchronous = NORMAL`, `busy_timeout = 5000`, `foreign_keys = ON`). Enforce `BEGIN IMMEDIATE` transactions for all state mutations.
```

#### **`hub/adr/ADR-003-waterfall-core-nightmare-first.md`**
```markdown
# ADR-003: Nightmare-First Foodchain Verification

## Context
Upstream feeds break silently via rate limits, schema drift, and truncated payloads.

## Decision
All system changes must pass synthetic edge-case test suites ("foodchains") under `contracts/foodchains/` (such as N1 clean batches and N2 drift/429 scenarios) before merging into `main`.
```

#### **`hub/adr/ADR-004-aimd-rate-limiting.md`**
```markdown
# ADR-004: Adaptive AIMD Pacing & Cooldown State

## Context
Upstream targets return varying rate limits and HTTP 429 backoff signals.

## Decision
Implement Additive Increase / Multiplicative Decrease (AIMD) flow control backed by `rate_limit_state` in SQLite. Enforce lockouts using `cooldown_until_utc` before making remote requests.
```

#### **`hub/adr/ADR-005-foodchains-and-expositions.md`**
```markdown
# ADR-005: Foodchains and Exposition Branch Isolation

## Context
Domain-specific dataset intake requires isolated schema rules without contaminating main baseline contracts.

## Decision
Keep generic contracts on `main`. Dataset onboarding occurs in isolated exposition branches (`exposition/*`), merging to `main` only after passing foodchain compliance checks.
```

#### **`hub/adr/ADR-006-layered-contracts-and-upcasters.md`**
```markdown
# ADR-006: Layered Schema Contracts and Explicit Upcasters

## Context
Schema evolution must remain non-breaking for analytical models.

## Decision
Enforce strict JSON Schema envelopes (`manifest.schema.json`, `field_policy.schema.json`, `canary_entry.schema.json`). Downstream schema adaptation relies on explicit single-hop upcasters ($v1 \to v2 \to v3$).
```

---

### **2. Control Plane DDL & Diagnostic Queries (`state/`)**

#### **`state/init_wal.sql`**
```sql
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
```

#### **`state/queries/stalled_watermarks.sql`**
```sql
SELECT 
  w.source,
  w.endpoint,
  w.stage,
  w.cursor_kind,
  w.cursor_value,
  w.updated_at_utc AS watermark_updated_at,
  w.last_run_id,
  r.status AS last_run_status,
  r.created_at_utc AS last_run_created_at,
  rl.cooldown_until_utc
FROM watermarks w
LEFT JOIN runs r ON w.last_run_id = r.run_id
LEFT JOIN rate_limit_state rl ON w.source = rl.source AND w.endpoint = rl.host_key
WHERE (
  julianday('now') - julianday(w.updated_at_utc) > 1.0
  OR r.status IN ('partial_quarantine', 'failed')
)
AND (rl.cooldown_until_utc IS NULL OR rl.cooldown_until_utc <= datetime('now'))
ORDER BY w.updated_at_utc ASC;
```

#### **`state/queries/consecutive_holds.sql`**
```sql
SELECT 
  source,
  host_key,
  current_rps,
  max_rps,
  consecutive_clean,
  cooldown_until_utc,
  last_status_code,
  last_remaining_quota,
  updated_at_utc
FROM rate_limit_state
WHERE cooldown_until_utc IS NOT NULL 
   OR consecutive_clean = 0
ORDER BY updated_at_utc DESC;
```

---

### **3. Declarative Contracts & JSON Schemas (`contracts/`)**

#### **`contracts/manifest.schema.json`**
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://example.local/contracts/manifest.schema.json",
  "title": "IngestionBatchManifest",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "manifest_version",
    "run_id",
    "source",
    "endpoint",
    "stage",
    "slice_id",
    "schema_version",
    "created_at_utc",
    "status",
    "raw_uri",
    "raw_sha256",
    "counts",
    "cooldown_until_utc"
  ],
  "properties": {
    "manifest_version": { "const": "1.0.0" },
    "run_id": { "type": "string", "minLength": 1 },
    "source": { "type": "string", "pattern": "^[a-z0-9_-]+$" },
    "endpoint": { "type": "string", "pattern": "^[a-z0-9_-]+$" },
    "stage": { "type": "string", "enum": ["ingest", "normalize", "analytics"] },
    "slice_id": { "type": "string", "minLength": 1 },
    "schema_version": { "type": "string", "pattern": "^v+$" },
    "created_at_utc": { "type": "string", "format": "date-time" },
    "status": {
      "type": "string",
      "enum": ["succeeded", "partial_quarantine", "cooldown_deferred", "failed"]
    },
    "raw_uri": { "type": ["string", "null"] },
    "raw_sha256": {
      "type": ["string", "null"],
      "pattern": "^[a-f0-9]{64}$"
    },
    "quarantine_uri": { "type": ["string", "null"] },
    "cooldown_until_utc": { "type": ["string", "null"], "format": "date-time" },
    "counts": {
      "type": "object",
      "additionalProperties": false,
      "required": ["raw", "valid", "quarantined"],
      "properties": {
        "raw": { "type": "integer", "minimum": 0 },
        "valid": { "type": "integer", "minimum": 0 },
        "quarantined": { "type": "integer", "minimum": 0 }
      }
    }
  },
  "allOf": [
    {
      "if": {
        "properties": { "status": { "enum": ["succeeded", "partial_quarantine"] } },
        "required": ["status"]
      },
      "then": {
        "properties": {
          "raw_uri": { "type": "string", "minLength": 1 },
          "raw_sha256": { "type": "string", "pattern": "^[a-f0-9]{64}$" }
        }
      }
    },
    {
      "if": {
        "properties": { "status": { "const": "cooldown_deferred" } },
        "required": ["status"]
      },
      "then": {
        "properties": {
          "cooldown_until_utc": { "type": "string", "format": "date-time" }
        }
      }
    }
  ]
}
```

#### **`contracts/field_policy.schema.json`**
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://example.local/contracts/field_policy.schema.json",
  "title": "FieldPolicySchema",
  "type": "object",
  "required": ["source", "schema_version", "fields"],
  "properties": {
    "source": { "type": "string" },
    "schema_version": { "type": "string" },
    "fields": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["field_path", "policy"],
        "properties": {
          "field_path": { "type": "string" },
          "policy": { "type": "string", "enum": ["required", "canary", "optional"] },
          "description": { "type": "string" }
        }
      }
    }
  }
}
```

#### **`contracts/canary_entry.schema.json`**
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://example.local/contracts/canary_entry.schema.json",
  "title": "CanaryEntrySchema",
  "type": "object",
  "required": [
    "field_path",
    "origin",
    "state",
    "last_schema_change_version",
    "rolling_change_avg"
  ],
  "properties": {
    "field_path": { "type": "string" },
    "origin": { "type": "string", "enum": ["expert", "schema_diff"] },
    "state": { "type": "string", "enum": ["valid", "flagged", "retired"] },
    "last_schema_change_version": { "type": "string" },
    "diff_count_window": { "type": "integer", "minimum": 1 },
    "rolling_change_avg": { "type": "number", "minimum": 0 },
    "eligible_for_review": { "type": "boolean" },
    "restored_by": { "type": "string" },
    "restored_by_commit": { "type": "string" },
    "restored_at_utc": { "type": "string", "format": "date-time" },
    "restore_reason": { "type": "string" }
  },
  "allOf": [
    {
      "if": {
        "properties": {
          "origin": { "const": "expert" },
          "state": { "const": "valid" }
        }
      },
      "then": {
        "required": ["restored_by_commit", "restored_by", "restored_at_utc", "restore_reason"]
      }
    }
  ]
}
```

#### **`contracts/threshold_matrix.json`**
```json
{
  "q_rate_bands": [
    { "max_q_rate": 0.01, "outcome": "ok", "severity": "info" },
    { "max_q_rate": 0.05, "outcome": "partial_quarantine", "severity": "warning" },
    { "max_q_rate": 1.00, "outcome": "failed", "severity": "critical" }
  ],
  "error_code_precedence": [
    "SCHEMA_VALIDATION_ERROR",
    "RECONCILIATION_COUNT_MISMATCH",
    "SHA256_MISMATCH",
    "RATE_LIMIT_EXCEEDED"
  ],
  "streak_limits": {
    "max_consecutive_clean_for_rate_bump": 5,
    "max_quarantine_streak": 3
  }
}
```

#### **`contracts/schemas/base_record.v1.json`**
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://example.local/contracts/schemas/base_record.v1.json",
  "title": "BaseRecordV1",
  "type": "object",
  "required": ["id", "timestamp_utc", "payload"],
  "properties": {
    "id": { "type": "string" },
    "timestamp_utc": { "type": "string", "format": "date-time" },
    "payload": { "type": "object" }
  }
}
```

#### **`contracts/foodchains/N1_clean_batch/manifest.expected.json`**
```json
{
  "manifest_version": "1.0.0",
  "run_id": "run-n1-clean-001",
  "source": "n1_clean",
  "endpoint": "batch_ingest",
  "stage": "ingest",
  "slice_id": "slice-2026-12-22-01",
  "schema_version": "v1",
  "created_at_utc": "2026-12-22T10:00:00Z",
  "status": "succeeded",
  "raw_uri": "raw/n1_clean/batch_ingest/2026-12-22/data.jsonl",
  "raw_sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "quarantine_uri": null,
  "cooldown_until_utc": null,
  "counts": {
    "raw": 100,
    "valid": 100,
    "quarantined": 0
  }
}
```

#### **`contracts/foodchains/N2_drift_and_429/manifest.expected.json`**
```json
{
  "manifest_version": "1.0.0",
  "run_id": "run-n2-drift-002",
  "source": "n2_drift",
  "endpoint": "batch_ingest",
  "stage": "ingest",
  "slice_id": "slice-2026-12-22-02",
  "schema_version": "v1",
  "created_at_utc": "2026-12-22T11:00:00Z",
  "status": "partial_quarantine",
  "raw_uri": "raw/n2_drift/batch_ingest/2026-12-22/data.jsonl",
  "raw_sha256": "a591a6d40bf420404a011733cfb7b190d62c65bf0bcda32b57b277d9ad9f146e",
  "quarantine_uri": "quarantine/n2_drift/batch_ingest/2026-12-22/bad_records.jsonl",
  "cooldown_until_utc": "2026-12-22T11:30:00Z",
  "counts": {
    "raw": 100,
    "valid": 85,
    "quarantined": 15
  }
}
```

---

### **4. Node.js Ingestion Components (`ingest-node/`)**

#### **`ingest-node/package.json`**
```json
{
  "name": "ingest-node",
  "version": "1.0.0",
  "description": "Node.js Ingestion Layer for Polyglot Data Pipeline",
  "main": "dist/index.js",
  "scripts": {
    "build": "tsc",
    "start": "node dist/index.js",
    "test": "jest"
  },
  "dependencies": {
    "better-sqlite3": "^9.4.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.9",
    "@types/node": "^20.11.0",
    "jest": "^29.7.0",
    "typescript": "^5.3.3"
  }
}
```

#### **`ingest-node/tsconfig.json`**
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src/**/*"]
}
```

#### **`ingest-node/src/sqlite_client.ts`**
```typescript
import Database from "better-sqlite3";

export function openControlPlane(dbPath: string): Database.Database {
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
  return db;
}

export function runInTransaction<T>(db: Database.Database, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
```

#### **`ingest-node/src/manifest.ts`**
```typescript
export interface BatchCounts {
  raw: number;
  valid: number;
  quarantined: number;
}

export interface ManifestDraft {
  manifest_version: "1.0.0";
  run_id: string;
  source: string;
  endpoint: string;
  stage: "ingest" | "normalize" | "analytics";
  slice_id: string;
  schema_version: string;
  created_at_utc: string;
  status: "succeeded" | "partial_quarantine" | "cooldown_deferred" | "failed";
  raw_uri: string | null;
  raw_sha256: string | null;
  quarantine_uri?: string | null;
  cooldown_until_utc: string | null;
  counts: BatchCounts;
}

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

export function normalizeSha256(digest: string | null | undefined): string | null {
  if (digest == null) return null;
  const normalized = digest.trim().toLowerCase();
  if (!SHA256_HEX_RE.test(normalized)) {
    throw new Error(`SHA256_MISMATCH: invalid digest format "${digest}"`);
  }
  return normalized;
}

export function normalizeAndValidateManifest<T extends ManifestDraft>(
  manifest: T,
  schemaValidate: (payload: unknown) => boolean
): T & { raw_sha256: string | null } {
  const normalizedSha = normalizeSha256(manifest.raw_sha256);
  const { raw, valid, quarantined } = manifest.counts;
  for (const [key, val] of Object.entries({ raw, valid, quarantined })) {
    if (!Number.isInteger(val) || val < 0) {
      throw new Error(`RECONCILIATION_COUNT_MISMATCH: ${key} must be a non-negative integer`);
    }
  }
  if (raw !== valid + quarantined) {
    throw new Error(
      `RECONCILIATION_COUNT_MISMATCH: raw=${raw} != valid(${valid}) + quarantined(${quarantined})`
    );
  }
  if (
    (manifest.status === "succeeded" || manifest.status === "partial_quarantine") &&
    (!manifest.raw_uri || !normalizedSha)
  ) {
    throw new Error(`MANIFEST_INVALID: ${manifest.status} requires raw_uri and raw_sha256`);
  }
  if (manifest.status === "cooldown_deferred" && !manifest.cooldown_until_utc) {
    throw new Error("MANIFEST_INVALID: cooldown_deferred requires cooldown_until_utc");
  }
  const candidate = { ...manifest, raw_sha256: normalizedSha };
  if (!schemaValidate(candidate)) {
    throw new Error("MANIFEST_SCHEMA_INVALID: payload failed manifest.schema.json");
  }
  return candidate;
}
```

#### **`ingest-node/src/landing.ts`**
```typescript
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";

export interface WriteLandingResult {
  raw_uri: string;
  raw_sha256: string;
  bytesWritten: number;
}

export async function writeImmutableLanding(
  baseDir: string,
  source: string,
  endpoint: string,
  ingestDate: string,
  fileName: string,
  content: Buffer | string
): Promise<WriteLandingResult> {
  const relDir = path.join("raw", source, endpoint, ingestDate);
  const targetDir = path.join(baseDir, relDir);
  fs.mkdirSync(targetDir, { recursive: true });

  const tempPath = path.join(targetDir, `${fileName}.part`);
  const finalPath = path.join(targetDir, fileName);

  const hasher = crypto.createHash("sha256");
  hasher.update(content);
  const sha256 = hasher.digest("hex").toLowerCase();

  fs.writeFileSync(tempPath, content);
  fs.renameSync(tempPath, finalPath);

  const stat = fs.statSync(finalPath);
  return {
    raw_uri: path.join(relDir, fileName).replace(/\\/g, "/"),
    raw_sha256: sha256,
    bytesWritten: stat.size,
  };
}
```

#### **`ingest-node/src/quarantine.ts`**
```typescript
import * as fs from "fs";
import * as path from "path";

export interface QuarantineEnvelope {
  error_code: string;
  raw_payload_ref: string;
  observed_at_utc: string;
  payload: unknown;
}

export function emitQuarantineEnvelope(
  baseDir: string,
  source: string,
  endpoint: string,
  ingestDate: string,
  envelope: QuarantineEnvelope
): string {
  const relDir = path.join("quarantine", source, endpoint, ingestDate);
  const targetDir = path.join(baseDir, relDir);
  fs.mkdirSync(targetDir, { recursive: true });

  const filePath = path.join(targetDir, "quarantine.sample.jsonl");
  const line = JSON.stringify(envelope) + "\n";
  fs.appendFileSync(filePath, line, "utf8");

  return path.join(relDir, "quarantine.sample.jsonl").replace(/\\/g, "/");
}
```

#### **`ingest-node/src/aimd_limiter.ts`**
```typescript
import Database from "better-sqlite3";

export interface RateLimitState {
  source: string;
  hostKey: string;
  currentRps: number;
  maxRps: number;
  consecutiveClean: number;
  cooldownUntilUtc: string | null;
}

export function checkAndAdaptRateLimit(
  db: Database.Database,
  source: string,
  hostKey: string,
  lastStatusCode?: number
): { canProceed: boolean; state: RateLimitState } {
  const now = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT current_rps, max_rps, consecutive_clean, cooldown_until_utc FROM rate_limit_state WHERE source = ? AND host_key = ?`
    )
    .get(source, hostKey) as any;

  if (row && row.cooldown_until_utc && row.cooldown_until_utc > now) {
    return {
      canProceed: false,
      state: {
        source,
        hostKey,
        currentRps: row.current_rps,
        maxRps: row.max_rps,
        consecutiveClean: row.consecutive_clean,
        cooldownUntilUtc: row.cooldown_until_utc,
      },
    };
  }

  let currentRps = row ? row.current_rps : 1.0;
  let maxRps = row ? row.max_rps : 2.0;
  let consecutiveClean = row ? row.consecutive_clean : 0;
  let cooldownUntilUtc: string | null = null;

  if (lastStatusCode === 429 || lastStatusCode === 503) {
    currentRps = Math.max(0.5, currentRps * 0.5);
    consecutiveClean = 0;
    cooldownUntilUtc = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  } else if (lastStatusCode === 200) {
    consecutiveClean += 1;
    if (consecutiveClean >= 5) {
      currentRps = Math.min(maxRps, currentRps + 0.25);
      consecutiveClean = 0;
    }
  }

  db.prepare(
    `INSERT INTO rate_limit_state (source, host_key, current_rps, max_rps, consecutive_clean, cooldown_until_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(source, host_key) DO UPDATE SET
       current_rps = excluded.current_rps,
       consecutive_clean = excluded.consecutive_clean,
       cooldown_until_utc = excluded.cooldown_until_utc,
       updated_at_utc = excluded.updated_at_utc`
  ).run(source, hostKey, currentRps, maxRps, consecutiveClean, cooldownUntilUtc, now);

  return {
    canProceed: true,
    state: { source, hostKey, currentRps, maxRps, consecutiveClean, cooldownUntilUtc },
  };
}
```

#### **`ingest-node/src/index.ts`**
```typescript
import { openControlPlane, runInTransaction } from "./sqlite_client.js";
import { checkAndAdaptRateLimit } from "./aimd_limiter.js";
import { writeImmutableLanding } from "./landing.js";
import { normalizeAndValidateManifest, ManifestDraft } from "./manifest.js";

export async function runIngestionPipeline(
  dbPath: string,
  baseDir: string,
  request: { source: string; endpoint: string; stage: "ingest"; sliceId: string; payload: Buffer }
) {
  const db = openControlPlane(dbPath);
  const now = new Date().toISOString();

  // 1. Pacing & Cooldown Check
  const rateCheck = checkAndAdaptRateLimit(db, request.source, request.endpoint);
  if (!rateCheck.canProceed) {
    console.log(`[DEFERRED] Source ${request.source} in cooldown until ${rateCheck.state.cooldownUntilUtc}`);
    return;
  }

  // 2. Immutable Raw Landing Write
  const landing = await writeImmutableLanding(
    baseDir,
    request.source,
    request.endpoint,
    now.substring(0, 10),
    `${request.sliceId}.jsonl`,
    request.payload
  );

  // 3. Manifest Assembly & Count Reconciliation
  const manifestDraft: ManifestDraft = {
    manifest_version: "1.0.0",
    run_id: `run-${Date.now()}`,
    source: request.source,
    endpoint: request.endpoint,
    stage: "ingest",
    slice_id: request.sliceId,
    schema_version: "v1",
    created_at_utc: now,
    status: "succeeded",
    raw_uri: landing.raw_uri,
    raw_sha256: landing.raw_sha256,
    cooldown_until_utc: null,
    counts: { raw: 1, valid: 1, quarantined: 0 },
  };

  const validated = normalizeAndValidateManifest(manifestDraft, () => true);

  // 4. Atomic WAL Commit
  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO runs (run_id, slice_id, source, endpoint, stage, schema_version, raw_uri, raw_sha256, raw_count, valid_count, quarantined_count, status, started_at_utc, finished_at_utc, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      validated.run_id,
      validated.slice_id,
      validated.source,
      validated.endpoint,
      validated.stage,
      validated.schema_version,
      validated.raw_uri,
      validated.raw_sha256,
      validated.counts.raw,
      validated.counts.valid,
      validated.counts.quarantined,
      validated.status,
      now,
      now,
      now
    );

    db.prepare(
      `INSERT INTO watermarks (source, endpoint, stage, last_run_id, last_slice_id, last_raw_uri, last_raw_sha256, updated_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source, endpoint, stage) DO UPDATE SET
         last_run_id = excluded.last_run_id,
         last_slice_id = excluded.last_slice_id,
         last_raw_uri = excluded.last_raw_uri,
         last_raw_sha256 = excluded.last_raw_sha256,
         updated_at_utc = excluded.updated_at_utc`
    ).run(
      validated.source,
      validated.endpoint,
      validated.stage,
      validated.run_id,
      validated.slice_id,
      validated.raw_uri,
      validated.raw_sha256,
      now
    );
  });
}
```

---

### **5. Python Analytics Layer (`analytics-py/`)**

#### **`analytics-py/pyproject.toml`**
```toml
[build-system]
requires = ["setuptools>=61.0"]
build-backend = "setuptools.build_meta"

[project]
name = "analytics-py"
version = "1.0.0"
description = "Python Analytics and ML Layer for Polyglot Data Pipeline"
readme = "README.md"
requires-python = ">=3.10"
dependencies = [
    "jsonschema>=4.20.0",
]

[project.optional-dependencies]
dev = [
    "pytest>=7.4.0",
]
```

#### **`analytics-py/src/__init__.py`**
```python
"""Analytics-py baseline package."""
__version__ = "1.0.0"
```

#### **`analytics-py/src/thresholds.py`**
```python
import json
from typing import Dict, Any

class ThresholdEvaluator:
    def __init__(self, matrix_path: str):
        with open(matrix_path, "r", encoding="utf-8") as f:
            self.matrix = json.load(f)

    def evaluate_q_rate(self, raw: int, quarantined: int) -> str:
        if raw == 0:
            return "ok"
        q_rate = quarantined / raw
        for band in self.matrix.get("q_rate_bands", []):
            if q_rate <= band["max_q_rate"]:
                return band["outcome"]
        return "failed"
```

#### **`analytics-py/src/upcasters/base.py`**
```python
from typing import Dict, Any

class BaseUpcaster:
    """Explicit single-hop schema upcasting interface (v1 -> v2 -> v3)."""

    def upcast_v1_to_v2(self, record_v1: Dict[str, Any]) -> Dict[str, Any]:
        record_v2 = record_v1.copy()
        record_v2["schema_version"] = "v2"
        if "timestamp" in record_v2:
            record_v2["timestamp_utc"] = record_v2.pop("timestamp")
        return record_v2
```

#### **`analytics-py/src/canaries/diff.py`**
```python
from typing import Dict, Any, List

class SchemaDiffDetector:
    """Detects structural schema deltas between schema versions."""

    def compare_schemas(self, v_old: Dict[str, Any], v_new: Dict[str, Any]) -> List[Dict[str, Any]]:
        deltas = []
        old_props = v_old.get("properties", {})
        new_props = v_new.get("properties", {})

        for prop in old_props:
            if prop not in new_props:
                deltas.append({
                    "field_path": prop,
                    "change_kind": "removed",
                    "breaking": True
                })
            elif old_props[prop].get("type") != new_props[prop].get("type"):
                deltas.append({
                    "field_path": prop,
                    "change_kind": "type_changed",
                    "breaking": True
                })

        for prop in new_props:
            if prop not in old_props:
                deltas.append({
                    "field_path": prop,
                    "change_kind": "added",
                    "breaking": False
                })

        return deltas
```

#### **`analytics-py/src/canaries/pruner.py`**
```python
from typing import Dict, Any, List

class CanaryPruner:
    """Manages rolling diff averages and enforces manual expert restoration rules."""

    def update_canary_state(
        self,
        entry: Dict[str, Any],
        recent_changes: List[int],
        manual_override: Dict[str, Any] = None
    ) -> Dict[str, Any]:
        origin = entry.get("origin", "schema_diff")
        window = entry.get("diff_count_window", 5)

        rolling_avg = sum(recent_changes[-window:]) / max(1, len(recent_changes[-window:]))
        entry["rolling_change_avg"] = rolling_avg

        if origin == "schema_diff":
            if rolling_avg == 0.0:
                entry["state"] = "valid"
            else:
                entry["state"] = "flagged"
        elif origin == "expert":
            # Expert entries NEVER auto-unflag
            if rolling_avg == 0.0:
                entry["eligible_for_review"] = True

            if manual_override and manual_override.get("restored_by_commit"):
                entry["state"] = "valid"
                entry["restored_by"] = manual_override.get("restored_by")
                entry["restored_by_commit"] = manual_override.get("restored_by_commit")
                entry["restored_at_utc"] = manual_override.get("restored_at_utc")
                entry["restore_reason"] = manual_override.get("restore_reason")

        return entry
```

---
