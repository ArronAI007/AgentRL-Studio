import { parseArgs } from "node:util";
import type { EvaluationRun, TrainingRun } from "@agentrl/domain";
import { AgentRLClient } from "@agentrl/sdk";
import {
  deriveHarborResourceIds,
  discoverHarborEnvironment,
  type DiscoveredHarborEnvironment,
} from "./harbor.js";
import {
  discoverNemoGymEnvironment,
  type DiscoveredNemoGymEnvironment,
} from "./nemo-gym.js";

type Client = Pick<
  AgentRLClient,
  | "addTeamMember"
  | "createExperiment"
  | "createRollout"
  | "createTeam"
  | "createVerifier"
  | "cancelRollout"
  | "compareExperiment"
  | "compareFrameworks"
  | "createEnvironment"
  | "createEvaluationRun"
  | "createTrainingRun"
  | "exportDataset"
  | "getDataset"
  | "getEvaluationRun"
  | "getExecutionPolicy"
  | "getRollout"
  | "getTask"
  | "getTrainingRun"
  | "importHarbor"
  | "listAdapters"
  | "listEnvironments"
  | "listPlugins"
  | "listRollouts"
  | "listTeams"
  | "listTrainingRuns"
  | "listVerifiers"
  | "putExecutionPolicy"
  | "registerPlugin"
>;

export interface CliDependencies {
  client?: Client;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  sleep?: (milliseconds: number) => Promise<void>;
  discoverHarbor?: (
    options: Parameters<typeof discoverHarborEnvironment>[0],
  ) => Promise<DiscoveredHarborEnvironment>;
  discoverNemoGym?: (
    options: Parameters<typeof discoverNemoGymEnvironment>[0],
  ) => Promise<DiscoveredNemoGymEnvironment>;
}

export async function runCli(
  argv: string[],
  dependencies: CliDependencies = {},
): Promise<number> {
  const env = dependencies.env ?? process.env;
  const cwd = dependencies.cwd ?? process.cwd();
  const stdout =
    dependencies.stdout ?? ((line: string) => process.stdout.write(`${line}\n`));
  const stderr =
    dependencies.stderr ?? ((line: string) => process.stderr.write(`${line}\n`));
  const sleep =
    dependencies.sleep ??
    ((milliseconds: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));

  try {
    if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
      printHelp(stdout);
      return 0;
    }
    const client =
      dependencies.client ??
      new AgentRLClient({
        baseUrl: env.AGENTRL_API_URL ?? "http://localhost:4000",
        token: requiredEnv(env, "AGENTRL_API_TOKEN"),
      });

    const [group, action, ...rest] = argv;
    if (group === "health") {
      await health(env, stdout);
      return 0;
    }
    if (group === "adapters") {
      await writeJson(stdout, await client.listAdapters());
      return 0;
    }
    if (group === "harbor" && action === "import") {
      await harborImport(rest, {
        client,
        env,
        cwd,
        stdout,
        discoverHarbor:
          dependencies.discoverHarbor ?? discoverHarborEnvironment,
      });
      return 0;
    }
    if (group === "nemo-gym" && action === "import") {
      await nemoGymImport(rest, {
        client,
        env,
        cwd,
        stdout,
        discoverNemoGym:
          dependencies.discoverNemoGym ?? discoverNemoGymEnvironment,
      });
      return 0;
    }
    if (group === "verifier") {
      await verifierCommand(action, rest, { client, env, stdout });
      return 0;
    }
    if (group === "team") {
      await teamCommand(action, rest, { client, env, stdout });
      return 0;
    }
    if (group === "policy") {
      await policyCommand(action, rest, { client, stdout });
      return 0;
    }
    if (group === "plugin") {
      await pluginCommand(action, rest, { client, env, stdout });
      return 0;
    }
    if (group === "rollout") {
      await rolloutCommand(action, rest, { client, stdout, sleep });
      return 0;
    }
    if (group === "experiment" && action === "create") {
      await experimentCreate(rest, {
        client,
        env,
        stdout,
      });
      return 0;
    }
    if (group === "experiment" && action === "compare") {
      await experimentCompare(rest, { client, stdout });
      return 0;
    }
    if (group === "experiment" && action === "compare-frameworks") {
      await experimentCompareFrameworks(rest, { client, stdout });
      return 0;
    }
    if (group === "dataset") {
      await datasetCommand(action, rest, { client, env, stdout });
      return 0;
    }
    if (group === "training") {
      await trainingCommand(action, rest, { client, env, stdout, sleep });
      return 0;
    }
    if (group === "evaluation") {
      await evaluationCommand(action, rest, { client, env, stdout, sleep });
      return 0;
    }
    throw new CliError(`Unknown command: ${argv.join(" ")}`);
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function health(
  env: NodeJS.ProcessEnv,
  stdout: (line: string) => void,
): Promise<void> {
  const baseUrl = (env.AGENTRL_API_URL ?? "http://localhost:4000").replace(
    /\/$/,
    "",
  );
  const response = await fetch(`${baseUrl}/health`);
  if (!response.ok) {
    throw new CliError(`Control API health check failed: ${response.status}`);
  }
  await writeJson(stdout, await response.json());
}

async function harborImport(
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    cwd: string;
    stdout: (line: string) => void;
    discoverHarbor: (
      options: Parameters<typeof discoverHarborEnvironment>[0],
    ) => Promise<DiscoveredHarborEnvironment>;
  },
): Promise<void> {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: {
      project: { type: "string" },
      harness: { type: "string", default: "har_pi_local_v1" },
      version: { type: "string", default: "1.0.0" },
      "environment-id": { type: "string" },
      "verifier-id": { type: "string" },
      "created-by": { type: "string" },
      source: { type: "string" },
      python: { type: "string" },
      visibility: { type: "string", default: "project" },
      "owner-team": { type: "string" },
    },
  });
  const inputPath = parsed.positionals[0];
  if (!inputPath) {
    throw new CliError("Usage: agentrl harbor import <path> --project <id>");
  }
  const projectId = parsed.values.project;
  if (!projectId) {
    throw new CliError("--project is required");
  }
  const createdBy =
    parsed.values["created-by"] ??
    context.env.AGENTRL_ACTOR ??
    context.env.USER ??
    "local";
  if (
    parsed.values.visibility !== "project" &&
    parsed.values.visibility !== "private"
  ) {
    throw new CliError("--visibility must be project or private");
  }
  const environment = await context.discoverHarbor({
    path: inputPath,
    projectId,
    version: parsed.values.version,
    createdBy,
    ...(parsed.values["environment-id"]
      ? { environmentId: parsed.values["environment-id"] }
      : {}),
    ...(parsed.values.source ? { source: parsed.values.source } : {}),
    pythonExecutable:
      parsed.values.python ?? context.env.AGENTRL_PYTHON ?? "python3",
    cwd: context.cwd,
    env: context.env,
  });
  const ids = deriveHarborResourceIds(
    environment.spec.taskId,
    parsed.values.version,
    {
      ...(parsed.values["environment-id"]
        ? { environmentId: parsed.values["environment-id"] }
        : {}),
      ...(parsed.values["verifier-id"]
        ? { verifierId: parsed.values["verifier-id"] }
        : {}),
    },
  );

  const result = await context.client.importHarbor({
    projectId,
    environmentId: ids.environmentId,
    harnessVersionId: parsed.values.harness,
    verifierId: ids.verifierId,
    version: parsed.values.version,
    createdBy,
    source: environment.source,
    spec: environment.spec,
    visibility: parsed.values.visibility,
    ...(parsed.values["owner-team"]
      ? { ownerTeamId: parsed.values["owner-team"] }
      : {}),
  });
  await writeJson(context.stdout, result);
}

async function nemoGymImport(
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    cwd: string;
    stdout: (line: string) => void;
    discoverNemoGym: (
      options: Parameters<typeof discoverNemoGymEnvironment>[0],
    ) => Promise<DiscoveredNemoGymEnvironment>;
  },
): Promise<void> {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: {
      project: { type: "string" },
      version: { type: "string" },
      "environment-id": { type: "string" },
      "created-by": { type: "string" },
      source: { type: "string" },
      python: { type: "string" },
      visibility: { type: "string", default: "project" },
      "owner-team": { type: "string" },
    },
  });
  const inputPath = parsed.positionals[0];
  if (!inputPath) {
    throw new CliError("Usage: agentrl nemo-gym import <path> --project <id>");
  }
  const projectId = parsed.values.project;
  if (!projectId) {
    throw new CliError("--project is required");
  }
  const createdBy =
    parsed.values["created-by"] ??
    context.env.AGENTRL_ACTOR ??
    context.env.USER ??
    "local";
  if (
    parsed.values.visibility !== "project" &&
    parsed.values.visibility !== "private"
  ) {
    throw new CliError("--visibility must be project or private");
  }
  const environment = await context.discoverNemoGym({
    path: inputPath,
    projectId,
    createdBy,
    pythonExecutable:
      parsed.values.python ?? context.env.AGENTRL_PYTHON ?? "python3",
    cwd: context.cwd,
    env: context.env,
    ...(parsed.values.version ? { version: parsed.values.version } : {}),
    ...(parsed.values["environment-id"]
      ? { environmentId: parsed.values["environment-id"] }
      : {}),
    ...(parsed.values.source ? { source: parsed.values.source } : {}),
  });

  await writeJson(
    context.stdout,
    await context.client.createEnvironment({
      id: environment.id,
      projectId: environment.projectId,
      version: environment.version,
      provider: environment.provider,
      source: environment.source,
      spec: environment.spec,
      visibility: parsed.values.visibility,
      ...(parsed.values["owner-team"]
        ? { ownerTeamId: parsed.values["owner-team"] }
        : {}),
      createdBy: environment.createdBy,
    }),
  );
}

async function verifierCommand(
  action: string | undefined,
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    stdout: (line: string) => void;
  },
): Promise<void> {
  if (action === "list") {
    const parsed = parseArgs({
      args,
      options: { project: { type: "string" } },
    });
    await writeJson(
      context.stdout,
      await context.client.listVerifiers(parsed.values.project ?? ""),
    );
    return;
  }
  if (action !== "create") {
    throw new CliError("Usage: agentrl verifier <create|list>");
  }
  const parsed = parseArgs({
    args,
    options: {
      id: { type: "string" },
      project: { type: "string" },
      version: { type: "string", default: "1.0.0" },
      kind: { type: "string", default: "command" },
      config: { type: "string", default: "{}" },
      visibility: { type: "string", default: "project" },
      "owner-team": { type: "string" },
      "created-by": { type: "string" },
    },
  });
  const kind = parsed.values.kind;
  if (
    !["deterministic", "command", "composite"].includes(kind)
  ) {
    throw new CliError("--kind must be deterministic, command or composite");
  }
  if (
    parsed.values.visibility !== "project" &&
    parsed.values.visibility !== "private"
  ) {
    throw new CliError("--visibility must be project or private");
  }
  await writeJson(
    context.stdout,
    await context.client.createVerifier({
      id: requiredOption(parsed.values.id, "--id"),
      projectId: requiredOption(parsed.values.project, "--project"),
      version: parsed.values.version,
      kind: kind as "deterministic" | "command" | "composite",
      config: parseJsonObject(parsed.values.config, "--config"),
      visibility: parsed.values.visibility,
      ...(parsed.values["owner-team"]
        ? { ownerTeamId: parsed.values["owner-team"] }
        : {}),
      createdBy: actor(context.env, parsed.values["created-by"]),
    }),
  );
}

async function teamCommand(
  action: string | undefined,
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    stdout: (line: string) => void;
  },
): Promise<void> {
  if (action === "list") {
    const parsed = parseArgs({
      args,
      options: { project: { type: "string" } },
    });
    await writeJson(
      context.stdout,
      await context.client.listTeams(parsed.values.project ?? ""),
    );
    return;
  }
  if (action === "create") {
    const parsed = parseArgs({
      args,
      options: {
        id: { type: "string" },
        project: { type: "string" },
        name: { type: "string" },
        "created-by": { type: "string" },
      },
    });
    await writeJson(
      context.stdout,
      await context.client.createTeam({
        id: requiredOption(parsed.values.id, "--id"),
        projectId: requiredOption(parsed.values.project, "--project"),
        name: requiredOption(parsed.values.name, "--name"),
        createdBy: actor(context.env, parsed.values["created-by"]),
      }),
    );
    return;
  }
  if (action === "add-member") {
    const teamId = args[0];
    if (!teamId || teamId.startsWith("-")) {
      throw new CliError(
        "Usage: agentrl team add-member <team-id> --principal <id> [--role member|admin]",
      );
    }
    const parsed = parseArgs({
      args: args.slice(1),
      options: {
        principal: { type: "string" },
        role: { type: "string", default: "member" },
      },
    });
    if (parsed.values.role !== "member" && parsed.values.role !== "admin") {
      throw new CliError("--role must be member or admin");
    }
    await writeJson(
      context.stdout,
      await context.client.addTeamMember(teamId, {
        principalId: requiredOption(parsed.values.principal, "--principal"),
        role: parsed.values.role,
      }),
    );
    return;
  }
  throw new CliError("Usage: agentrl team <create|list|add-member>");
}

async function policyCommand(
  action: string | undefined,
  args: string[],
  context: {
    client: Client;
    stdout: (line: string) => void;
  },
): Promise<void> {
  if (action === "get") {
    const parsed = parseArgs({
      args,
      options: { project: { type: "string" } },
    });
    await writeJson(
      context.stdout,
      await context.client.getExecutionPolicy(
        requiredOption(parsed.values.project, "--project"),
      ),
    );
    return;
  }
  if (action !== "set") {
    throw new CliError("Usage: agentrl policy <get|set>");
  }
  const parsed = parseArgs({
    args,
    options: {
      project: { type: "string" },
      runtime: { type: "string", default: "docker" },
      network: { type: "string", default: "bridge" },
      "max-active": { type: "string", default: "8" },
      "require-integrity": { type: "string", default: "true" },
      labels: { type: "string", default: "{}" },
    },
  });
  if (!["docker", "kubernetes", "slurm"].includes(parsed.values.runtime)) {
    throw new CliError("--runtime must be docker, kubernetes or slurm");
  }
  if (parsed.values.network !== "none" && parsed.values.network !== "bridge") {
    throw new CliError("--network must be none or bridge");
  }
  const maximum = Number(parsed.values["max-active"]);
  if (!Number.isInteger(maximum) || maximum < 1 || maximum > 1000) {
    throw new CliError("--max-active must be an integer in 1..1000");
  }
  const labels = parseJsonObject(parsed.values.labels, "--labels");
  if (
    !Object.values(labels).every((value) => typeof value === "string")
  ) {
    throw new CliError("--labels values must be strings");
  }
  await writeJson(
    context.stdout,
    await context.client.putExecutionPolicy(
      requiredOption(parsed.values.project, "--project"),
      {
        runtime: parsed.values.runtime as
          | "docker"
          | "kubernetes"
          | "slurm",
        sandboxNetwork: parsed.values.network as "none" | "bridge",
        maxActiveRollouts: maximum,
        requireRewardIntegrity: parseBoolean(
          parsed.values["require-integrity"],
          "--require-integrity",
        ),
        labels: labels as Record<string, string>,
      },
    ),
  );
}

async function pluginCommand(
  action: string | undefined,
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    stdout: (line: string) => void;
  },
): Promise<void> {
  if (action === "list") {
    const parsed = parseArgs({
      args,
      options: {
        project: { type: "string" },
        kind: { type: "string" },
      },
    });
    await writeJson(
      context.stdout,
      await context.client.listPlugins(
        parsed.values.project ?? "",
        parsed.values.kind ?? "",
      ),
    );
    return;
  }
  if (action !== "register") {
    throw new CliError("Usage: agentrl plugin <register|list>");
  }
  const parsed = parseArgs({
    args,
    options: {
      id: { type: "string" },
      version: { type: "string", default: "1.0.0" },
      project: { type: "string" },
      kind: { type: "string" },
      entrypoint: { type: "string" },
      "config-schema": { type: "string", default: "{}" },
      capabilities: { type: "string", default: "{}" },
      "package-digest": { type: "string" },
      files: { type: "string", default: "[]" },
    },
  });
  const kind = requiredOption(parsed.values.kind, "--kind");
  if (
    !["environment", "verifier", "trainer", "harness", "policy"].includes(
      kind,
    )
  ) {
    throw new CliError("Unsupported plugin kind");
  }
  const capabilities = parseJsonObject(
    parsed.values.capabilities,
    "--capabilities",
  );
  if (
    !Object.values(capabilities).every(
      (value) => typeof value === "boolean",
    )
  ) {
    throw new CliError("--capabilities values must be booleans");
  }
  const files = JSON.parse(parsed.values.files) as unknown;
  if (!Array.isArray(files)) {
    throw new CliError("--files must be a JSON array");
  }
  await writeJson(
    context.stdout,
    await context.client.registerPlugin({
      id: requiredOption(parsed.values.id, "--id"),
      version: parsed.values.version,
      projectId: requiredOption(parsed.values.project, "--project"),
      kind: kind as
        | "environment"
        | "verifier"
        | "trainer"
        | "harness"
        | "policy",
      entrypoint: requiredOption(parsed.values.entrypoint, "--entrypoint"),
      configSchema: parseJsonObject(
        parsed.values["config-schema"],
        "--config-schema",
      ),
      capabilities: capabilities as Record<string, boolean>,
      ...(parsed.values["package-digest"]
        ? { packageDigest: parsed.values["package-digest"] }
        : {}),
      files: files as Array<{
        path: string;
        digest: string;
        sizeBytes: number;
      }>,
    }),
  );
}

async function experimentCreate(
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    stdout: (line: string) => void;
  },
): Promise<void> {
  const parsed = parseArgs({
    args,
    options: {
      id: { type: "string" },
      project: { type: "string" },
      name: { type: "string" },
      description: { type: "string", default: "" },
      "created-by": { type: "string" },
    },
  });
  const id = requiredOption(parsed.values.id, "--id");
  const projectId = requiredOption(parsed.values.project, "--project");
  const name = requiredOption(parsed.values.name, "--name");
  const createdBy =
    parsed.values["created-by"] ??
    context.env.AGENTRL_ACTOR ??
    context.env.USER ??
    "local";
  await writeJson(
    context.stdout,
    await context.client.createExperiment({
      id,
      projectId,
      name,
      description: parsed.values.description,
      createdBy,
    }),
  );
}

async function experimentCompare(
  args: string[],
  context: {
    client: Client;
    stdout: (line: string) => void;
  },
): Promise<void> {
  const experimentId = args[0];
  if (!experimentId || experimentId.startsWith("-")) {
    throw new CliError("Usage: agentrl experiment compare <experiment-id> [--training-run <id>]");
  }
  const parsed = parseArgs({
    args: args.slice(1),
    options: { "training-run": { type: "string" } },
  });
  await writeJson(
    context.stdout,
    await context.client.compareExperiment(
      experimentId,
      parsed.values["training-run"],
    ),
  );
}

async function experimentCompareFrameworks(
  args: string[],
  context: {
    client: Client;
    stdout: (line: string) => void;
  },
): Promise<void> {
  const experimentId = args[0];
  if (!experimentId || experimentId.startsWith("-")) {
    throw new CliError(
      "Usage: agentrl experiment compare-frameworks <experiment-id> [--training-runs <id,id>]",
    );
  }
  const parsed = parseArgs({
    args: args.slice(1),
    options: { "training-runs": { type: "string" } },
  });
  await writeJson(
    context.stdout,
    await context.client.compareFrameworks(
      experimentId,
      parsed.values["training-runs"]
        ?.split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  );
}

async function datasetCommand(
  action: string | undefined,
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    stdout: (line: string) => void;
  },
): Promise<void> {
  if (action === "get") {
    const id = args[0];
    if (!id || id.startsWith("-")) {
      throw new CliError("Usage: agentrl dataset get <dataset-id>");
    }
    await writeJson(context.stdout, await context.client.getDataset(id));
    return;
  }
  if (action !== "export") {
    throw new CliError("Usage: agentrl dataset <export|get>");
  }
  const parsed = parseArgs({
    args,
    options: {
      id: { type: "string" },
      version: { type: "string", default: "1.0.0" },
      project: { type: "string" },
      experiment: { type: "string" },
      rollouts: { type: "string" },
      metadata: { type: "string", default: "{}" },
      "created-by": { type: "string" },
    },
  });
  const id = requiredOption(parsed.values.id, "--id");
  const projectId = requiredOption(parsed.values.project, "--project");
  const rolloutIds = parsed.values.rollouts
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  await writeJson(
    context.stdout,
    await context.client.exportDataset({
      id,
      version: parsed.values.version,
      projectId,
      ...(parsed.values.experiment
        ? { experimentId: parsed.values.experiment }
        : {}),
      ...(rolloutIds?.length ? { rolloutIds } : {}),
      format: "jsonl",
      metadata: parseJsonObject(parsed.values.metadata, "--metadata"),
      createdBy:
        parsed.values["created-by"] ??
        context.env.AGENTRL_ACTOR ??
        context.env.USER ??
        "local",
    }),
  );
}

async function trainingCommand(
  action: string | undefined,
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    stdout: (line: string) => void;
    sleep: (milliseconds: number) => Promise<void>;
  },
): Promise<void> {
  if (action === "list") {
    const parsed = parseArgs({
      args,
      options: { project: { type: "string" } },
    });
    await writeJson(
      context.stdout,
      await context.client.listTrainingRuns(parsed.values.project ?? ""),
    );
    return;
  }
  if (action === "get" || action === "watch") {
    const id = args[0];
    if (!id || id.startsWith("-")) {
      throw new CliError(`Usage: agentrl training ${action} <training-run-id>`);
    }
    if (action === "watch") {
      await watchObject<TrainingRun>(id, context, (value) => value.status, [
        "succeeded",
        "failed",
        "cancelled",
      ], context.client.getTrainingRun.bind(context.client));
      return;
    }
    await writeJson(context.stdout, await context.client.getTrainingRun(id));
    return;
  }
  if (action !== "create") {
    throw new CliError("Usage: agentrl training <create|list|get|watch>");
  }
  const parsed = parseArgs({
    args,
    options: {
      id: { type: "string" },
      project: { type: "string" },
      experiment: { type: "string" },
      dataset: { type: "string" },
      "base-model": { type: "string" },
      "trained-model": { type: "string" },
      backend: { type: "string", default: "agent-lightning" },
      "backend-version": { type: "string", default: "1.0.4" },
      "backend-config": { type: "string", default: "{}" },
      hyperparameters: { type: "string", default: "{}" },
      "created-by": { type: "string" },
    },
  });
  const id = requiredOption(parsed.values.id, "--id");
  await writeJson(
    context.stdout,
    await context.client.createTrainingRun({
      id,
      projectId: requiredOption(parsed.values.project, "--project"),
      experimentId: requiredOption(parsed.values.experiment, "--experiment"),
      datasetVersionId: requiredOption(parsed.values.dataset, "--dataset"),
      baseModelEndpointId: requiredOption(
        parsed.values["base-model"],
        "--base-model",
      ),
      ...(parsed.values["trained-model"]
        ? { trainedModelEndpointId: parsed.values["trained-model"] }
        : {}),
      backend: {
        id: parsed.values.backend,
        version: parsed.values["backend-version"],
        config: parseJsonObject(
          parsed.values["backend-config"],
          "--backend-config",
        ),
      },
      hyperparameters: parseJsonObject(
        parsed.values.hyperparameters,
        "--hyperparameters",
      ),
      createdBy:
        parsed.values["created-by"] ??
        context.env.AGENTRL_ACTOR ??
        context.env.USER ??
        "local",
    }),
  );
}

async function evaluationCommand(
  action: string | undefined,
  args: string[],
  context: {
    client: Client;
    env: NodeJS.ProcessEnv;
    stdout: (line: string) => void;
    sleep: (milliseconds: number) => Promise<void>;
  },
): Promise<void> {
  if (action === "get" || action === "watch") {
    const id = args[0];
    if (!id || id.startsWith("-")) {
      throw new CliError(`Usage: agentrl evaluation ${action} <evaluation-run-id>`);
    }
    if (action === "watch") {
      await watchObject<EvaluationRun>(id, context, (value) => value.status, [
        "succeeded",
        "failed",
        "cancelled",
      ], context.client.getEvaluationRun.bind(context.client));
      return;
    }
    await writeJson(context.stdout, await context.client.getEvaluationRun(id));
    return;
  }
  if (action !== "create") {
    throw new CliError("Usage: agentrl evaluation <create|get|watch>");
  }
  const parsed = parseArgs({
    args,
    options: {
      id: { type: "string" },
      project: { type: "string" },
      experiment: { type: "string" },
      "training-run": { type: "string" },
      stage: { type: "string" },
      model: { type: "string" },
      tasks: { type: "string" },
      input: { type: "string", default: "{}" },
      "created-by": { type: "string" },
    },
  });
  const stage = requiredOption(parsed.values.stage, "--stage");
  if (stage !== "before" && stage !== "after") {
    throw new CliError("--stage must be before or after");
  }
  const taskVersionIds = requiredOption(parsed.values.tasks, "--tasks")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  await writeJson(
    context.stdout,
    await context.client.createEvaluationRun({
      id: requiredOption(parsed.values.id, "--id"),
      projectId: requiredOption(parsed.values.project, "--project"),
      experimentId: requiredOption(parsed.values.experiment, "--experiment"),
      ...(parsed.values["training-run"]
        ? { trainingRunId: parsed.values["training-run"] }
        : {}),
      stage,
      modelEndpointId: requiredOption(parsed.values.model, "--model"),
      taskVersionIds,
      input: parseJsonObject(parsed.values.input, "--input"),
      createdBy:
        parsed.values["created-by"] ??
        context.env.AGENTRL_ACTOR ??
        context.env.USER ??
        "local",
    }),
  );
}

async function watchObject<T>(
  id: string,
  context: {
    stdout: (line: string) => void;
    sleep: (milliseconds: number) => Promise<void>;
  },
  statusOf: (value: T) => string,
  terminal: string[],
  load: (id: string) => Promise<T>,
): Promise<void> {
  let previous = "";
  while (true) {
    const value = await load(id);
    const status = statusOf(value);
    if (status !== previous) {
      await writeJson(context.stdout, value);
      previous = status;
    }
    if (terminal.includes(status)) {
      return;
    }
    await context.sleep(1000);
  }
}

function parseJsonObject(
  value: string,
  option: string,
): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("must be a JSON object");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new CliError(
      `${option} is invalid JSON object: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

function parseBoolean(value: string, option: string): boolean {
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  throw new CliError(`${option} must be true or false`);
}

function actor(env: NodeJS.ProcessEnv, explicit?: string): string {
  return explicit ?? env.AGENTRL_ACTOR ?? env.USER ?? "local";
}

async function rolloutCommand(
  action: string | undefined,
  args: string[],
  context: {
    client: Client;
    stdout: (line: string) => void;
    sleep: (milliseconds: number) => Promise<void>;
  },
): Promise<void> {
  if (action === "list") {
    const parsed = parseArgs({
      args,
      options: { project: { type: "string" } },
    });
    await writeJson(
      context.stdout,
      await context.client.listRollouts(parsed.values.project ?? ""),
    );
    return;
  }
  if (action === "get" || action === "cancel" || action === "watch") {
    const id = args[0];
    if (!id || id.startsWith("-")) {
      throw new CliError(`Usage: agentrl rollout ${action} <rollout-id>`);
    }
    if (action === "cancel") {
      await writeJson(context.stdout, await context.client.cancelRollout(id));
      return;
    }
    if (action === "watch") {
      let previous = "";
      while (true) {
        const rollout = await context.client.getRollout(id);
        if (rollout.status !== previous) {
          await writeJson(context.stdout, rollout);
          previous = rollout.status;
        }
        if (
          ["succeeded", "failed", "cancelled"].includes(rollout.status)
        ) {
          return;
        }
        await context.sleep(1000);
      }
    }
    await writeJson(context.stdout, await context.client.getRollout(id));
    return;
  }
  if (action === "create") {
    await rolloutCreate(args, context);
    return;
  }
  throw new CliError(
    "Usage: agentrl rollout <create|list|get|watch|cancel>",
  );
}

async function rolloutCreate(
  args: string[],
  context: {
    client: Client;
    stdout: (line: string) => void;
  },
): Promise<void> {
  const parsed = parseArgs({
    args,
    options: {
      task: { type: "string" },
      experiment: { type: "string" },
      model: { type: "string" },
      harness: { type: "string" },
      verifier: { type: "string" },
      input: { type: "string", default: "{}" },
    },
  });
  const taskId = requiredOption(parsed.values.task, "--task");
  const experimentId = requiredOption(parsed.values.experiment, "--experiment");
  const modelEndpointId = requiredOption(parsed.values.model, "--model");
  const task = await context.client.getTask(taskId);
  let input: Record<string, unknown>;
  try {
    const parsedInput = JSON.parse(parsed.values.input) as unknown;
    if (
      !parsedInput ||
      typeof parsedInput !== "object" ||
      Array.isArray(parsedInput)
    ) {
      throw new Error("must be a JSON object");
    }
    input = parsedInput as Record<string, unknown>;
  } catch (error) {
    throw new CliError(
      `--input is invalid JSON object: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  await writeJson(
    context.stdout,
    await context.client.createRollout({
      projectId: task.projectId,
      experimentId,
      taskVersionId: task.id,
      harnessVersionId: parsed.values.harness ?? task.defaultHarness.id,
      modelEndpointId,
      verifierVersionId: parsed.values.verifier ?? task.verifier.id,
      input,
    }),
  );
}

function requiredEnv(
  env: NodeJS.ProcessEnv,
  name: string,
): string {
  const value = env[name];
  if (!value) {
    throw new CliError(`${name} is required`);
  }
  return value;
}

function requiredOption(
  value: string | undefined,
  name: string,
): string {
  if (!value) {
    throw new CliError(`${name} is required`);
  }
  return value;
}

async function writeJson(
  stdout: (line: string) => void,
  value: unknown,
): Promise<void> {
  stdout(JSON.stringify(value, null, 2));
}

function printHelp(stdout: (line: string) => void): void {
  stdout(`AgentRL Studio CLI

Usage:
  agentrl health
  agentrl adapters
  agentrl harbor import <path> --project <id> [--harness <id>] [--version <version>]
  agentrl nemo-gym import <path> --project <id> [--visibility project|private] [--owner-team <id>]
  agentrl verifier create|list [--visibility project|private]
  agentrl team create|list|add-member
  agentrl policy get|set --project <id> --runtime docker|kubernetes|slurm
  agentrl plugin register|list [--kind environment|verifier|trainer|harness|policy]
  agentrl experiment create --id <id> --project <id> --name <name>
  agentrl experiment compare <experiment-id> [--training-run <id>]
  agentrl experiment compare-frameworks <experiment-id> [--training-runs <id,id>]
  agentrl dataset export --id <id> --project <id> [--experiment <id>]
  agentrl dataset get <dataset-id>
  agentrl training create --id <id> --project <id> --experiment <id>
    --dataset <id> --base-model <id> --backend-config <json>
  agentrl training list|get|watch
  agentrl evaluation create --id <id> --project <id> --experiment <id>
    --stage before|after --model <id> --tasks <id,id>
  agentrl evaluation get|watch
  agentrl rollout create --task <id> --experiment <id> --model <id> [--input <json>]
  agentrl rollout list [--project <id>]
  agentrl rollout get <rollout-id>
  agentrl rollout watch <rollout-id>
  agentrl rollout cancel <rollout-id>

Environment:
  AGENTRL_API_URL        Defaults to http://localhost:4000
  AGENTRL_API_TOKEN      Required for API commands
  AGENTRL_PYTHON         Defaults to python3
`);
}

class CliError extends Error {}
