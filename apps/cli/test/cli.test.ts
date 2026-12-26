import { describe, expect, it, vi } from "vitest";
import type { Rollout, TaskSpec } from "@agentrl/domain";
import { deriveHarborResourceIds } from "../src/harbor.js";
import { runCli, type CliDependencies } from "../src/cli.js";

const task: TaskSpec = {
  id: "tsk_calculator",
  version: "1.0.0",
  digest: `sha256:${"1".repeat(64)}`,
  projectId: "prj_local",
  createdBy: "operator",
  createdAt: new Date(0).toISOString(),
  name: "Fix calculator",
  description: "Repair calculator",
  environment: {
    id: "env_calculator",
    version: "1.0.0",
    digest: `sha256:${"2".repeat(64)}`,
  },
  defaultHarness: {
    id: "har_pi_local_v1",
    version: "1.0.0",
    digest: `sha256:${"3".repeat(64)}`,
  },
  verifier: {
    id: "ver_calculator",
    version: "1.0.0",
    digest: `sha256:${"4".repeat(64)}`,
  },
  inputSchema: {},
  metadata: {},
};

const rollout: Rollout = {
  id: "rol_1",
  projectId: task.projectId,
  experimentId: "exp_local",
  task: { id: task.id, version: task.version, digest: task.digest },
  environment: task.environment,
  harness: task.defaultHarness,
  modelEndpoint: {
    id: "mdl_local",
    version: "1.0.0",
    digest: `sha256:${"5".repeat(64)}`,
  },
  verifier: task.verifier,
  status: "queued",
  attempt: 0,
  input: {},
  createdAt: new Date(0).toISOString(),
};

function client() {
  return {
    createRollout: vi.fn(async () => rollout),
    createExperiment: vi.fn(async () => ({ id: "exp_local" })),
    getRollout: vi.fn(async () => rollout),
    getTask: vi.fn(async () => task),
    listRollouts: vi.fn(async () => [rollout]),
    cancelRollout: vi.fn(async () => ({ ...rollout, status: "cancelled" as const })),
    importHarbor: vi.fn(async () => ({
      environment: { id: "env_imported" },
      verifier: { id: "ver_imported" },
      task,
    })),
    listAdapters: vi.fn(async () => [
      {
        id: "agent-lightning",
        version: "1.0.4",
        kind: "trainer",
      },
    ]),
    createEnvironment: vi.fn(async (input: { id: string }) => ({
      ...input,
      digest: `sha256:${"9".repeat(64)}`,
      createdAt: new Date(0).toISOString(),
    })),
    listEnvironments: vi.fn(async () => []),
    createVerifier: vi.fn(async (input: { id: string }) => ({
      ...input,
      digest: `sha256:${"a".repeat(64)}`,
      createdAt: new Date(0).toISOString(),
    })),
    listVerifiers: vi.fn(async () => []),
    createTeam: vi.fn(async (input: { id: string }) => ({
      ...input,
      createdAt: new Date(0).toISOString(),
    })),
    listTeams: vi.fn(async () => []),
    addTeamMember: vi.fn(async () => ({
      teamId: "team_1",
      principalId: "api-operator",
      role: "member",
      createdAt: new Date(0).toISOString(),
    })),
    getExecutionPolicy: vi.fn(async () => ({
      projectId: "prj_local",
      runtime: "docker",
      sandboxNetwork: "bridge",
      maxActiveRollouts: 8,
      requireRewardIntegrity: true,
      labels: {},
      updatedBy: "system",
      updatedAt: new Date(0).toISOString(),
    })),
    putExecutionPolicy: vi.fn(async (projectId: string, input: object) => ({
      projectId,
      ...input,
      updatedBy: "api-admin",
      updatedAt: new Date(0).toISOString(),
    })),
    registerPlugin: vi.fn(async (input: { id: string }) => ({
      ...input,
      status: "declared",
      createdAt: new Date(0).toISOString(),
    })),
    listPlugins: vi.fn(async () => []),
    exportDataset: vi.fn(async () => ({
      id: "dataset_1",
      version: "1.0.0",
      digest: `sha256:${"8".repeat(64)}`,
      artifactDigest: `sha256:${"8".repeat(64)}`,
      projectId: "prj_local",
      experimentId: "exp_local",
      rolloutIds: ["rol_1"],
      recordCount: 1,
      metadata: {},
      format: "jsonl" as const,
      createdBy: "operator",
      createdAt: new Date(0).toISOString(),
    })),
    getDataset: vi.fn(),
    createTrainingRun: vi.fn(),
    getTrainingRun: vi.fn(),
    listTrainingRuns: vi.fn(async () => []),
    createEvaluationRun: vi.fn(),
    getEvaluationRun: vi.fn(),
    compareExperiment: vi.fn(async () => ({ delta: {} })),
    compareFrameworks: vi.fn(async () => ({ entries: [] })),
  };
}

describe("CLI", () => {
  it("creates a rollout from task defaults", async () => {
    const fakeClient = client();
    const output: string[] = [];
    const code = await runCli(
      [
        "rollout",
        "create",
        "--task",
        task.id,
        "--experiment",
        "exp_local",
        "--model",
        "mdl_local",
      ],
      { client: fakeClient, stdout: (line) => output.push(line) },
    );

    expect(code).toBe(0);
    expect(fakeClient.getTask).toHaveBeenCalledWith(task.id);
    expect(fakeClient.createRollout).toHaveBeenCalledWith({
      projectId: task.projectId,
      experimentId: "exp_local",
      taskVersionId: task.id,
      harnessVersionId: task.defaultHarness.id,
      modelEndpointId: "mdl_local",
      verifierVersionId: task.verifier.id,
      input: {},
    });
    expect(JSON.parse(output[0] ?? "{}").id).toBe("rol_1");
  });

  it("imports a discovered Harbor task atomically", async () => {
    const fakeClient = client();
    const output: string[] = [];
    const dependencies: CliDependencies = {
      client: fakeClient,
      stdout: (line) => output.push(line),
      discoverHarbor: vi.fn(async () => ({
        id: "env_derived",
        version: "1.0.0",
        digest: `sha256:${"6".repeat(64)}`,
        projectId: "prj_local",
        provider: "harbor",
        source: "examples/harbor-tasks/fix-calculator",
        createdBy: "operator",
        spec: {
          taskId: "tsk_harbor_calculator",
          taskName: "Fix calculator",
          taskDescription: "Repair calculator",
          taskFile: "task.toml",
          workspace: "workspace",
          testCommand: ["python3", "-m", "unittest"],
          testTimeoutSeconds: 120,
          files: [
            {
              path: "task.toml",
              digest: `sha256:${"7".repeat(64)}`,
              sizeBytes: 20,
            },
          ],
        },
      })),
    };

    const code = await runCli(
      [
        "harbor",
        "import",
        "examples/harbor-tasks/fix-calculator",
        "--project",
        "prj_local",
        "--created-by",
        "operator",
      ],
      dependencies,
    );

    expect(code).toBe(0);
    expect(fakeClient.importHarbor).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "prj_local",
        environmentId: "env_tsk_harbor_calculator_1_0_0",
        verifierId: "ver_tsk_harbor_calculator_1_0_0",
        harnessVersionId: "har_pi_local_v1",
      }),
    );
    expect(JSON.parse(output[0] ?? "{}").environment.id).toBe("env_imported");
  });

  it("derives stable resource identifiers", () => {
    expect(
      deriveHarborResourceIds("tsk-calculator/v1", "1.0.0"),
    ).toEqual({
      environmentId: "env_tsk_calculator_v1_1_0_0",
      verifierId: "ver_tsk_calculator_v1_1_0_0",
    });
  });

  it("exports a content-addressed dataset from CLI", async () => {
    const fakeClient = client();
    const output: string[] = [];
    const code = await runCli(
      [
        "dataset",
        "export",
        "--id",
        "dataset_1",
        "--project",
        "prj_local",
        "--experiment",
        "exp_local",
        "--rollouts",
        "rol_1,rol_2",
        "--metadata",
        '{"purpose":"test"}',
      ],
      { client: fakeClient, stdout: (line) => output.push(line) },
    );

    expect(code).toBe(0);
    expect(fakeClient.exportDataset).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "dataset_1",
        experimentId: "exp_local",
        rolloutIds: ["rol_1", "rol_2"],
        metadata: { purpose: "test" },
      }),
    );
    expect(JSON.parse(output[0] ?? "{}").recordCount).toBe(1);
  });

  it("prints the backend capability matrix", async () => {
    const fakeClient = client();
    const output: string[] = [];

    const code = await runCli(["adapters"], {
      client: fakeClient,
      stdout: (line) => output.push(line),
    });

    expect(code).toBe(0);
    expect(fakeClient.listAdapters).toHaveBeenCalledOnce();
    expect(JSON.parse(output[0] ?? "{}")[0].id).toBe("agent-lightning");
  });

  it("imports a NeMo Gym environment manifest", async () => {
    const fakeClient = client();
    const output: string[] = [];
    const code = await runCli(
      [
        "nemo-gym",
        "import",
        "examples/nemo-gym/calculator",
        "--project",
        "prj_local",
      ],
      {
        client: fakeClient,
        stdout: (line) => output.push(line),
        discoverNemoGym: vi.fn(async () => ({
          id: "env_nemo_gym_calculator_0_1_0",
          version: "0.1.0",
          digest: `sha256:${"9".repeat(64)}`,
          projectId: "prj_local",
          provider: "nemo_gym" as const,
          source: "examples/nemo-gym/calculator",
          spec: { datasets: [] },
          createdBy: "operator",
        })),
      },
    );

    expect(code).toBe(0);
    expect(fakeClient.createEnvironment).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "env_nemo_gym_calculator_0_1_0",
        provider: "nemo_gym",
        version: "0.1.0",
      }),
    );
    expect(JSON.parse(output[0] ?? "{}").provider).toBe("nemo_gym");
  });

  it("compares training backends on a common task set", async () => {
    const fakeClient = client();
    const output: string[] = [];

    const code = await runCli(
      [
        "experiment",
        "compare-frameworks",
        "exp_local",
        "--training-runs",
        "trn_agent,trn_rllm",
      ],
      { client: fakeClient, stdout: (line) => output.push(line) },
    );

    expect(code).toBe(0);
    expect(fakeClient.compareFrameworks).toHaveBeenCalledWith("exp_local", [
      "trn_agent",
      "trn_rllm",
    ]);
    expect(JSON.parse(output[0] ?? "{}").entries).toEqual([]);
  });

  it("configures a managed execution policy", async () => {
    const fakeClient = client();
    const output: string[] = [];

    const code = await runCli(
      [
        "policy",
        "set",
        "--project",
        "prj_local",
        "--runtime",
        "kubernetes",
        "--network",
        "none",
        "--max-active",
        "4",
        "--require-integrity",
        "true",
      ],
      { client: fakeClient, stdout: (line) => output.push(line) },
    );

    expect(code).toBe(0);
    expect(fakeClient.putExecutionPolicy).toHaveBeenCalledWith("prj_local", {
      runtime: "kubernetes",
      sandboxNetwork: "none",
      maxActiveRollouts: 4,
      requireRewardIntegrity: true,
      labels: {},
    });
    expect(JSON.parse(output[0] ?? "{}").runtime).toBe("kubernetes");
  });

  it("registers a declared plugin manifest", async () => {
    const fakeClient = client();
    const output: string[] = [];

    const code = await runCli(
      [
        "plugin",
        "register",
        "--id",
        "environment-calculator",
        "--project",
        "prj_local",
        "--kind",
        "environment",
        "--entrypoint",
        "agentrl.environments:calculator",
        "--capabilities",
        '{"deterministic":true}',
      ],
      { client: fakeClient, stdout: (line) => output.push(line) },
    );

    expect(code).toBe(0);
    expect(fakeClient.registerPlugin).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "environment-calculator",
        kind: "environment",
        capabilities: { deterministic: true },
      }),
    );
    expect(JSON.parse(output[0] ?? "{}").status).toBe("declared");
  });
});
