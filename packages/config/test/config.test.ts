import { describe, expect, it } from "vitest";
import { serverConfigSchema } from "../src/index.js";

describe("serverConfigSchema", () => {
  it("rejects an omitted API token", () => {
    expect(() =>
      serverConfigSchema.parse({
        AGENTRL_DATABASE_URL: "postgres://localhost/agentrl",
        AGENTRL_INTERNAL_TOKEN: "internal",
      }),
    ).toThrow();
  });

  it("rejects reusing the admin token as the read-only token", () => {
    expect(() =>
      serverConfigSchema.parse({
        AGENTRL_DATABASE_URL: "postgres://localhost/agentrl",
        AGENTRL_API_TOKEN: "same",
        AGENTRL_READ_TOKEN: "same",
        AGENTRL_INTERNAL_TOKEN: "internal",
      }),
    ).toThrow("AGENTRL_READ_TOKEN must differ");
  });

  it("requires complete S3 settings when S3 storage is selected", () => {
    expect(() =>
      serverConfigSchema.parse({
        AGENTRL_DATABASE_URL: "postgres://localhost/agentrl",
        AGENTRL_ARTIFACT_STORE: "s3",
        AGENTRL_API_TOKEN: "admin",
        AGENTRL_INTERNAL_TOKEN: "internal",
      }),
    ).toThrow("AGENTRL_S3_ENDPOINT");
  });

  it("rejects reusing the operator token", () => {
    expect(() =>
      serverConfigSchema.parse({
        AGENTRL_DATABASE_URL: "postgres://localhost/agentrl",
        AGENTRL_API_TOKEN: "admin",
        AGENTRL_OPERATOR_TOKEN: "admin",
        AGENTRL_INTERNAL_TOKEN: "internal",
      }),
    ).toThrow("AGENTRL_OPERATOR_TOKEN must differ");
  });
});
