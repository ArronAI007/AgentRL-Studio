#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  AgentRLClient,
  type RegisterPluginInput,
} from "@agentrl/sdk";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const projectId = "prj_local";
const experimentId = "exp_harbor_smoke";
const teamId = "team_stage4";
const environmentId = "env_private_stage4";
const verifierId = "ver_private_stage4";
const pluginId = "calculator-environment";
const apiUrl = process.env.AGENTRL_API_URL ?? "http://localhost:4000";
const admin = new AgentRLClient({
  baseUrl: apiUrl,
  token: requiredEnv("AGENTRL_API_TOKEN"),
});
const operator = new AgentRLClient({
  baseUrl: apiUrl,
  token: process.env.AGENTRL_OPERATOR_TOKEN ?? "agentrl-local-operator-token",
});
const viewer = new AgentRLClient({
  baseUrl: apiUrl,
  token: process.env.AGENTRL_READ_TOKEN ?? "agentrl-local-read-token",
});

await waitForUrl(`${apiUrl.replace(/\/$/, "")}/health`, "Control API");

const teams = await admin.listTeams(projectId);
if (!teams.some((team) => team.id === teamId)) {
  await admin.createTeam({
    id: teamId,
    projectId,
    name: "Stage 4 validation team",
    createdBy: "stage4-smoke",
  });
}
await admin.addTeamMember(teamId, {
  principalId: "api-operator",
  role: "member",
});

let privateEnvironment = (
  await operator.listEnvironments(projectId)
).find((environment) => environment.id === environmentId);
if (!privateEnvironment) {
  privateEnvironment = await operator.createEnvironment({
    id: environmentId,
    projectId,
    version: "1.0.0",
    provider: "nemo_gym",
    source: "stage4-smoke",
    spec: {
      taskName: "private-stage4-environment",
      managed: true,
    },
    visibility: "private",
    ownerTeamId: teamId,
    createdBy: "api-operator",
  });
}

let privateVerifier = (
  await operator.listVerifiers(projectId)
).find((verifier) => verifier.id === verifierId);
if (!privateVerifier) {
  privateVerifier = await operator.createVerifier({
    id: verifierId,
    projectId,
    version: "1.0.0",
    kind: "command",
    config: {
      command: ["true"],
      timeoutSeconds: 5,
    },
    visibility: "private",
    ownerTeamId: teamId,
    createdBy: "api-operator",
  });
}

const viewerEnvironments = await viewer.listEnvironments(projectId);
const viewerVerifiers = await viewer.listVerifiers(projectId);
if (
  viewerEnvironments.some((environment) => environment.id === environmentId) ||
  viewerVerifiers.some((verifier) => verifier.id === verifierId)
) {
  throw new Error("Private resources leaked to a non-member viewer");
}

const executionPolicy = await admin.putExecutionPolicy(projectId, {
  runtime: "docker",
  sandboxNetwork: "bridge",
  maxActiveRollouts: 8,
  requireRewardIntegrity: true,
  labels: { "agentrl.dev/managed": "true" },
});
const viewerPolicy = await viewer.getExecutionPolicy(projectId);
if (
  executionPolicy.requireRewardIntegrity !== true ||
  viewerPolicy.maxActiveRollouts !== 8
) {
  throw new Error("Managed execution policy was not persisted");
}

const pluginPath = path.join(
  repoRoot,
  "examples/plugins/calculator-environment.json",
);
const plugin = JSON.parse(
  await readFile(pluginPath, "utf8"),
) as RegisterPluginInput;
const plugins = await admin.listPlugins(projectId, "environment");
if (!plugins.some((item) => item.id === pluginId && item.version === plugin.version)) {
  await admin.registerPlugin(plugin);
}

const rollouts = await admin.listRollouts(projectId);
const verified = rollouts.find(
  (rollout) =>
    rollout.experimentId === experimentId && rollout.status === "succeeded",
);
if (!verified || verified.integrityStatus !== "passed") {
  throw new Error(
    `Verified rollout is missing a passed reward-integrity report: ${JSON.stringify(verified)}`,
  );
}

process.stdout.write(
  `${JSON.stringify(
    {
      ok: true,
      teamId,
      privateEnvironmentId: privateEnvironment.id,
      privateVerifierId: privateVerifier.id,
      viewerPrivateEnvironmentCount: viewerEnvironments.filter((item) =>
        item.id === environmentId,
      ).length,
      executionPolicy: viewerPolicy,
      plugin: {
        id: plugin.id,
        version: plugin.version,
        status: "declared",
      },
      rewardIntegrity: {
        rolloutId: verified.id,
        status: verified.integrityStatus,
      },
    },
    null,
    2,
  )}\n`,
);

async function waitForUrl(url: string, label: string): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // Control API is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${label} did not become healthy at ${url}`);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}
