import { describe, expect, it } from "vitest";
import { InMemoryAdapterCatalog } from "../src/index.js";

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

