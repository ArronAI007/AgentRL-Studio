import { describe, expect, it } from "vitest";
import type { Database } from "../src/db/client.js";
import { Stage3Service } from "../src/stage3.js";

describe("Stage3Service", () => {
  it("publishes the built-in backend capability matrix", () => {
    const service = new Stage3Service(null as unknown as Database);
    const adapters = service.listAdapters();

    expect(adapters.map((adapter) => adapter.id)).toEqual([
      "agent-lightning",
      "rllm",
      "verl",
      "skyrl",
      "areal",
      "harbor",
      "nemo-gym",
    ]);
    expect(adapters.find((adapter) => adapter.id === "rllm")).toMatchObject({
      kind: "trainer",
      runtime: "isolated-bridge",
      requiresGpu: true,
      available: false,
    });
  });
});
