import { describe, expect, it } from "vitest";
import { can } from "../src/index.js";

describe("RBAC", () => {
  it("keeps operator away from internal worker permissions", () => {
    expect(can({ id: "operator", roles: ["operator"] }, "rollout:write")).toBe(
      true,
    );
    expect(
      can({ id: "operator", roles: ["operator"] }, "worker:internal"),
    ).toBe(false);
    expect(
      can({ id: "admin", roles: ["admin"] }, "team:manage"),
    ).toBe(true);
  });
});
