import { describe, expect, it } from "vitest";
import { BUILT_IN_ADAPTERS, InMemoryAdapterCatalog } from "../src/index.js";

describe("InMemoryAdapterCatalog", () => {
  it("returns a stable sorted adapter list", () => {
    const catalog = new InMemoryAdapterCatalog();
    catalog.register({
      id: "verl",
      version: "0.1.0",
      kind: "trainer",
      capabilities: { onlineRl: true },
      available: false,
    });
    catalog.register({
      id: "agent-lightning",
      version: "0.1.0",
      kind: "trainer",
      capabilities: { onlineRl: true },
      available: false,
    });

    expect(catalog.list().map((adapter) => adapter.id)).toEqual([
      "agent-lightning",
      "verl",
    ]);
  });
});

describe("BUILT_IN_ADAPTERS", () => {
  it("publishes the stage-three capability matrix", () => {
    expect(BUILT_IN_ADAPTERS.map((adapter) => adapter.id)).toEqual([
      "agent-lightning",
      "rllm",
      "verl",
      "skyrl",
      "areal",
      "harbor",
      "nemo-gym",
    ]);
    expect(
      BUILT_IN_ADAPTERS.find((adapter) => adapter.id === "skyrl"),
    ).toMatchObject({
      version: "0.3.1",
      runtime: "isolated-bridge",
      requiresGpu: true,
      capabilities: {
        onlineRl: true,
        sft: false,
      },
    });
  });
});
