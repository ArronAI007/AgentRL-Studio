import { mkdir, writeFile } from "node:fs/promises";
import type { ExecutionContext } from "./internal-client.js";

export interface PiRuntimePaths {
  agentDir: string;
  sessionDir: string;
}

export async function preparePiRuntime(
  paths: PiRuntimePaths,
  context: ExecutionContext,
): Promise<void> {
  await mkdir(paths.agentDir, { recursive: true });
  await mkdir(paths.sessionDir, { recursive: true });
  await writeFile(
    `${paths.agentDir}/models.json`,
    `${JSON.stringify(
      {
        providers: {
          agentrl: {
            name: "AgentRL Studio",
            baseUrl: context.model.baseUrl,
            api: compatibleApi(context.model.provider),
            apiKey: "$AGENTRL_MODEL_API_KEY",
            compat: {
              supportsDeveloperRole: false,
              supportsReasoningEffort: false,
            },
            models: [
              {
                id: context.model.model,
                name: context.model.model,
              },
            ],
          },
        },
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

export function buildPiArguments(
  defaultArgs: string[],
  model: string,
): string[] {
  if (defaultArgs.includes("--mode")) {
    return [...defaultArgs];
  }
  return [
    ...defaultArgs,
    "--mode",
    "json",
    "--no-extensions",
    "--no-skills",
    "--no-prompt-templates",
    "--no-themes",
    "--no-context-files",
    "--model",
    `agentrl/${model}`,
  ];
}

export function buildTaskPrompt(context: ExecutionContext): string {
  const input = JSON.stringify(context.rollout.input, null, 2);
  return [
    "Complete this AgentRL Studio task in the current workspace.",
    "",
    `Task: ${context.task.name}`,
    context.task.description,
    "",
    `Rollout input: ${input}`,
    "",
    "Use the available built-in tools, verify your changes, and then finish.",
  ].join("\n");
}

function compatibleApi(provider: string): string {
  if (provider === "anthropic-compatible") {
    return "anthropic-messages";
  }
  if (provider === "openai-responses") {
    return "openai-responses";
  }
  return "openai-completions";
}

