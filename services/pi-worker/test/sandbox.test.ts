import { describe, expect, it } from "vitest";
import {
  buildSandboxedCommand,
  sandboxForExecutionPolicy,
} from "../src/sandbox.js";

describe("buildSandboxedCommand", () => {
  it("isolates a Docker rollout and never forwards the worker token", () => {
    const built = buildSandboxedCommand({
      sandbox: {
        mode: "docker",
        image: "agentrl/pi-sandbox:test",
        network: "none",
        localRunRoot: "/var/lib/runs",
        hostRunRoot: "/host/runs",
      },
      workspaceRoot: "/var/lib/runs/run-1",
      workdir: "/var/lib/runs/run-1/workspace",
      artifactsDir: "/var/lib/runs/run-1/.agentrl/artifacts",
      executable: "pi",
      args: ["--mode", "json"],
      environment: {
        AGENTRL_MODEL_BASE_URL: "http://host.docker.internal:8000/v1",
        PI_CODING_AGENT_DIR: "/var/lib/runs/run-1/.agentrl/pi-agent",
        PI_CODING_AGENT_SESSION_DIR: "/var/lib/runs/run-1/.agentrl/pi-sessions",
      },
      timeoutMs: 10_000,
    });

    expect(built.command.executable).toBe("docker");
    expect(built.command.args).toContain("--read-only");
    expect(built.command.args).toContain("--cap-drop");
    expect(built.command.args).toContain("type=bind,source=/host/runs/run-1,target=/workspace");
    expect(built.command.args).not.toContain("/var/run/docker.sock");
    expect(built.command.env.PI_CODING_AGENT_DIR).toBe(
      "/workspace/.agentrl/pi-agent",
    );
    expect(built.command.env.PI_CODING_AGENT_SESSION_DIR).toBe(
      "/workspace/.agentrl/pi-sessions",
    );
    expect(built.command.env.AGENTRL_INTERNAL_TOKEN).toBeUndefined();
  });

  it("enforces project network policy and managed local sandbox mode", () => {
    const docker = sandboxForExecutionPolicy(
      {
        mode: "docker",
        image: "agentrl/pi-sandbox:test",
        network: "bridge",
        localRunRoot: "/var/lib/runs",
        hostRunRoot: "/host/runs",
      },
      "docker",
      { runtime: "docker", sandboxNetwork: "none" },
    );
    expect(docker.network).toBe("none");

    expect(
      sandboxForExecutionPolicy(
        { mode: "local", localRunRoot: "/tmp/runs" },
        "kubernetes",
        { runtime: "kubernetes", sandboxNetwork: "none" },
      ).mode,
    ).toBe("local");
    expect(() =>
      sandboxForExecutionPolicy(
        {
          mode: "docker",
          image: "image",
          localRunRoot: "/tmp/runs",
          hostRunRoot: "/tmp/host",
        },
        "slurm",
        { runtime: "slurm", sandboxNetwork: "none" },
      ),
    ).toThrow("must use local sandbox mode");
  });
});
