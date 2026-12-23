import * as fs from "node:fs";
import * as path from "node:path";

export interface QuarantineEntry {
  source: string;
  endpoint: string;
  slice_id: string;
  reason: string;
  payload: unknown;
  created_at?: string;
}

const quarantineDir = ".quarantine";

export const ensureQuarantineDir = () => {
  if (!fs.existsSync(quarantineDir)) {
    fs.mkdirSync(quarantineDir, { recursive: true });
  }
};

export const writeQuarantinedPayload = (entry: QuarantineEntry): string => {
  const fileName = `${path.basename(entry.slice_id)}.json`;
  const filePath = path.join(quarantineDir, fileName);
  const jsonContent = JSON.stringify(entry.payload, null, 2);
  fs.writeFileSync(filePath, jsonContent + "\n");
  return filePath;
};

export const readQuarantinedFiles = (): QuarantineEntry[] => {
  ensureQuarantineDir();
  const entries: QuarantineEntry[] = [];
  if (!fs.existsSync(quarantineDir)) {
    return entries;
  }
  for (const file of fs.readdirSync(quarantineDir)) {
    if (file.endsWith(".json")) {
      try {
        const content = JSON.parse(fs.readFileSync(path.join(quarantineDir, file), "utf8"));
        entries.push({ ...content, source: "quarantine", endpoint: "unknown", created_at: new Date().toISOString() });
      } catch {
        // skip invalid JSON
      }
    }
  }
  return entries;
};

export const clearQuarantine = () => {
  ensureQuarantineDir();
  for (const file of fs.readdirSync(quarantineDir)) {
    try {
      fs.unlinkSync(path.join(quarantineDir, file));
    } catch {
      // ignore errors
    }
  }
};
