import { describe, expect, it } from "vitest";
import { InternalApiClient } from "../src/internal-client.js";

describe("InternalApiClient", () => {
  it("sends JSON content type for internal JSON requests", async () => {
    let contentType: string | null = null;
    let executionRuntime: unknown;
    const client = new InternalApiClient(
      "http://api.test",
      "internal",
      "worker-1",
      async (_input, init) => {
        contentType = new Headers(init?.headers).get("content-type");
        executionRuntime = (
          JSON.parse(String(init?.body)) as {
            executionRuntime?: string;
          }
        ).executionRuntime;
        return Response.json({ lease: null });
      },
    );

    await client.claim("rollout", "kubernetes");

    expect(contentType).toBe("application/json");
    expect(executionRuntime).toBe("kubernetes");
  });
});
