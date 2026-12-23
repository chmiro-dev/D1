import * as fs from "node:fs";
import * as crypto from "node:crypto";

export interface LandingPayload {
  data: unknown;
  timestamp?: string;
}

export const hashDoc = (doc: unknown): string => {
  const json = JSON.stringify(doc, Object.keys(doc).sort());
  return crypto.createHash("sha256").update(json).digest("hex");
};

export const computeChecksum = (docs: unknown[]): number => {
  let sum = 0;
  for (const doc of docs) {
    sum += hashDoc(doc).split("").reduce((a, b) => a + b.charCodeAt(0), 0);
  }
  return Math.abs(sum) % 10000;
};

export const readLandingDir = async (dir: string) => {
  const files: string[] = [];
  for await (const dirent of fs.readdir(dir, { withFileTypes: true })) {
    if (dirent.isFile() && dirent.name.endsWith(".json")) {
      files.push(path.join(dir, dirent.name));
    }
  }
  return files.sort();
};
