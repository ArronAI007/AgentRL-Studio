import { describe, expect, it } from "vitest";
import { AgentRLClient } from "../src/index.js";

describe("AgentRLClient", () => {
  it("uploads artifacts with a SHA-256 digest", async () => {
    let digestHeader: string | null = null;
    const client = new AgentRLClient({
      baseUrl: "http://agentrl.test",
      token: "admin",
      async fetch(_input, init) {
        digestHeader = new Headers(init?.headers).get("x-agentrl-digest");
        return Response.json(
          {
            digest: digestHeader,
            uri: "s3://bucket/key",
            mediaType: "text/plain",
            sizeBytes: 5,
            createdAt: new Date(0).toISOString(),
          },
          { status: 201 },
        );
      },
    });

    await client.uploadArtifact(new TextEncoder().encode("hello"), "text/plain");

    expect(digestHeader).toBe(
      "sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
  });
});

