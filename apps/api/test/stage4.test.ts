import { describe, expect, it } from "vitest";
import type { Principal } from "@agentrl/auth";
import type { Database } from "../src/db/client.js";
import { canReadResource, Stage4Service } from "../src/stage4.js";

describe("Stage4 private resource access", () => {
  const operator: Principal = { id: "api-operator", roles: ["operator"] };
  const admin: Principal = { id: "api-admin", roles: ["admin"] };

  it("keeps project resources visible and private resources team-scoped", () => {
    expect(canReadResource(operator, "project", null, new Set())).toBe(true);
    expect(canReadResource(operator, "private", "team_a", new Set(["team_a"]))).toBe(
      true,
    );
    expect(canReadResource(operator, "private", "team_a", new Set(["team_b"]))).toBe(
      false,
    );
    expect(canReadResource(admin, "private", "team_a", null)).toBe(true);
  });

  it("exposes stage-four services independently from storage setup", () => {
    const service = new Stage4Service(null as unknown as Database);
    expect(service).toBeInstanceOf(Stage4Service);
  });
});
