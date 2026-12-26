import { createHash } from "node:crypto";
import type { Digest } from "./models.js";

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }

  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .filter((key) => record[key] !== undefined)
      .map((key) => [key, canonicalize(record[key])]),
  );
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function sha256Digest(value: string | Uint8Array): Digest {
  const hash = createHash("sha256").update(value).digest("hex");
  return `sha256:${hash}`;
}

export function contentDigest(value: unknown): Digest {
  return sha256Digest(canonicalJson(value));
}
