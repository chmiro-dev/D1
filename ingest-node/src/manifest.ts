import * as fs from "node:fs";
import * as path from "node:path";
import { Schema } from "jsonschema";

export interface Manifest {
  slice_id: string;
  source: string;
  endpoint: string;
  stage: "ingest" | "normalize" | "analytics";
  schema_version: string;
  raw_uri?: string;
  raw_sha256?: string;
  quarantine_uri?: string;
  raw_count: number;
  valid_count: number;
  quarantined_count: number;
  status: "ok" | "partial_quarantine" | "cooldown_deferred" | "failed";
}

const manifestSchema = new Schema({
  required: ["slice_id", "source", "endpoint", "stage", "raw_count"],
  properties: {
    slice_id: { type: "string" },
    source: { type: "string" },
    endpoint: { type: "string" },
    stage: { enum: ["ingest", "normalize", "analytics"] },
    raw_count: { minimum: 0, type: "number" },
    valid_count: { minimum: 0, type: "number" },
    quarantined_count: { minimum: 0, type: "number" },
    status: { enum: ["ok", "partial_quarantine", "cooldown_deferred", "failed"] }
  }
});

export const readManifest = async (uri: string): Promise<Manifest> => {
  const jsonText = await fs.promises.readFile(uri, "utf8");
  return JSON.parse(jsonText);
};

export const validateManifest = (manifest: unknown): manifest is Manifest => {
  try {
    manifestSchema.validate(manifest);
    return true;
  } catch {
    return false;
  }
};
