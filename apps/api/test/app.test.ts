import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import type { ArtifactStore } from "../src/artifacts.js";
import type { ControlPlaneService } from "../src/service.js";
import type { Stage2Service } from "../src/stage2.js";
import type { Stage3Service } from "../src/stage3.js";
import type { Stage4Service } from "../src/stage4.js";

describe("artifact route", () => {
  it("keeps text/plain artifacts as binary", async () => {
    const bytes = Buffer.from("verifier stderr\n");
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    const put = vi.fn(async () => ({
      digest,
      uri: `s3://bucket/${digest}`,
      sizeBytes: bytes.byteLength,
    }));
    const service = {
      putArtifact: vi.fn(async () => ({
        digest,
        uri: `s3://bucket/${digest}`,
        mediaType: "text/plain",
        sizeBytes: bytes.byteLength,
        createdAt: new Date(0).toISOString(),
      })),
    } as unknown as ControlPlaneService;
    const artifacts: ArtifactStore = {
      put,
      get: vi.fn(),
    };
    const app = await buildApp({
      service,
      stage2: {} as Stage2Service,
      stage3: {} as Stage3Service,
      stage4: {} as Stage4Service,
      artifacts,
      apiToken: "admin",
      internalToken: "internal",
      maxArtifactBytes: 1024,
      logger: false,
      queue: {
        start: vi.fn(),
        stop: vi.fn(),
        publish: vi.fn(),
        claim: vi.fn(),
        complete: vi.fn(),
        fail: vi.fn(),
        heartbeat: vi.fn(),
      },
    });

    const response = await app.inject({
      method: "PUT",
      url: "/v1/artifacts",
      headers: {
        authorization: "Bearer admin",
        "content-type": "text/plain",
        "x-agentrl-digest": digest,
      },
      payload: bytes,
    });
    await app.close();

    expect(response.statusCode).toBe(201);
    expect(put).toHaveBeenCalledWith(expect.any(Buffer), digest);
  });
});
