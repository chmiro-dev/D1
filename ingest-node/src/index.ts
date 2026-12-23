import { StateStore, openState } from "./sqlite_client";
import { readManifest, validateManifest, Manifest } from "./manifest";
import { LandingPayload, hashDoc, readLandingDir } from "./landing";
import { ensureQuarantineDir, writeQuarantinedPayload, readQuarantinedFiles } from "./quarantine";
import { readRateLimitState, updatelRateLimitState, applyAIMD, isCooldownActive } from "./aimd_limiter";

const DB_PATH = process.env.DB_PATH || "./state.db";
const LANDING_DIR = process.env.LANDING_DIR || "./landing";
const RATE_LIMIT_SOURCE = process.env.RATE_LIMIT_SOURCE || "";
const RATE_LIMIT_HOST = process.env.RATE_LIMIT_HOST || "";

const state: StateStore = openState(DB_PATH);

interface Stream {
  source: string;
  endpoint: string;
  stage: "ingest" | "normalize" | "analytics";
}

const streamToProcess: Stream = {
  source: process.env.STREAM_SOURCE || "default",
  endpoint: process.env.STREAM_ENDPOINT || "/api/v1/items",
  stage: process.env.STREAM_STAGE || "ingest",
};

(async () => {
  console.log(`[ingest-node] Starting ingest worker for stream ${streamToProcess.source}:${streamToProcess.endpoint}`);

  ensureQuarantineDir();

  let lastRunId = state.read<string | null>("SELECT last_run_id FROM watermarks WHERE source = ? AND endpoint = ? AND stage = ?", [
    streamToProcess.source,
    streamToProcess.endpoint,
    streamToProcess.stage,
  ]);

  if (lastRunId === null) {
    lastRunId = crypto.randomUUID();
    state.exec(
      "INSERT INTO watermarks (source, endpoint, stage, cursor_kind, updated_at_utc, last_run_id) VALUES (?, ?, ?, 'none', ?, ?)",
      [streamToProcess.source, streamToProcess.endpoint, streamToProcess.stage, new Date().toISOString(), lastRunId]
    );
  }

  let processedCount = 0;

  for await (const landingFile of readLandingDir(LANDING_DIR)) {
    try {
      const manifestText = fs.readFileSync(landingFile, "utf8");
      const rawManifest: Manifest = JSON.parse(manifestText);

      if (!validateManifest(rawManifest)) {
        console.warn(`[ingest-node] Skipping invalid manifest at ${landingFile}`);
        continue;
      }

      const now = new Date().toISOString();
      state.exec(
        "INSERT INTO runs (run_id, slice_id, source, endpoint, stage, schema_version, raw_uri, raw_sha256, raw_count, valid_count, quarantined_count, status, created_at_utc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [lastRunId, rawManifest.slice_id, rawManifest.source, rawManifest.endpoint, rawManifest.stage, rawManifest.schema_version, rawManifest.raw_uri, rawManifest.raw_sha256, rawManifest.raw_count, rawManifest.raw_count, 0, "ok", now]
      );

      console.log(`[ingest-node] Processed slice ${rawManifest.slice_id} from ${landingFile}`);
      processedCount++;
    } catch (err) {
      console.error(`[ingest-node] Error processing ${landingFile}:`, err);
    } finally {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }

  console.log(`[ingest-node] Ingest complete. Processed ${processedCount} slices.`);
  state.close();
})();
