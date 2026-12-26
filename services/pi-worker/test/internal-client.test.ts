import { describe, expect, it } from "vitest";
import { InternalApiClient } from "../src/internal-client.js";

describe("InternalApiClient", () => {
  it("sends JSON content type for internal JSON requests", async () => {
    let contentType: string | null = null;
    const client = new InternalApiClient(
      "http://api.test",
      "internal",
      "worker-1",
      async (_input, init) => {
        contentType = new Headers(init?.headers).get("content-type");
        return Response.json({ lease: null });
      },
    );

    await client.claim("rollout");

    expect(contentType).toBe("application/json");
  });
});

