import { parseArgs } from "node:util";
import { AgentRLClient } from "@agentrl/sdk";
import {
  deriveHarborResourceIds,
  discoverHarborEnvironment,
  type DiscoveredHarborEnvironment,
} from "./harbor.js";

type Client = Pick<
  AgentRLClient,
  | "createExperiment"
  | "createRollout"
  | "cancelRollout"
  | "getRollout"
  | "getTask"
  | "importHarbor"
  | "listRollouts"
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
  });
  await writeJson(context.stdout, result);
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
  agentrl harbor import <path> --project <id> [--harness <id>] [--version <version>]
  agentrl experiment create --id <id> --project <id> --name <name>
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
