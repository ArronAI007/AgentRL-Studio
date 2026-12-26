import { describe, expect, it } from "vitest";
import { queueName } from "../src/index.js";

describe("queueName", () => {
  it("routes managed rollout runtimes to dedicated queues", () => {
    expect(queueName("rollout", "docker")).toBe("rollout");
    expect(queueName("rollout", "kubernetes")).toBe("rollout.kubernetes");
    expect(queueName("rollout", "slurm")).toBe("rollout.slurm");
    expect(queueName("verification", "kubernetes")).toBe("verification");
  });
});
