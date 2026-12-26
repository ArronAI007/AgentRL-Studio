import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ArtifactDigestMismatch,
  LocalArtifactStore,
} from "../src/artifacts.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("LocalArtifactStore", () => {
  it("stores content by verified SHA-256 digest", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "agentrl-artifacts-"));
    roots.push(root);
    const store = new LocalArtifactStore(root);
    const bytes = Buffer.from("deterministic evidence");
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

    const stored = await store.put(bytes, digest);

    expect(stored.digest).toBe(digest);
    expect(Buffer.from(await store.get(digest)).toString()).toBe(
      "deterministic evidence",
    );
  });

  it("rejects a mismatched digest before writing", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "agentrl-artifacts-"));
    roots.push(root);
    const store = new LocalArtifactStore(root);
    await expect(
      store.put(Buffer.from("changed"), `sha256:${"0".repeat(64)}`),
    ).rejects.toBeInstanceOf(ArtifactDigestMismatch);
  });
});

