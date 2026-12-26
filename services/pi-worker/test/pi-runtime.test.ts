import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExecutionContext } from "../src/internal-client.js";
import {
  buildPiArguments,
  buildTaskPrompt,
  preparePiRuntime,
} from "../src/pi-runtime.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("Pi runtime", () => {
  it("writes a compatible model config and explicit non-interactive arguments", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "agentrl-pi-runtime-"));
    roots.push(root);
    const agentDir = path.join(root, "agent");
    const sessionDir = path.join(root, "sessions");
    const context = {
      model: {
        baseUrl: "http://host.docker.internal:8000/v1",
        provider: "openai-compatible",
        model: "qwen2.5-coder",
      },
      task: {
        name: "Fix calculator",
        description: "Repair division.",
      },
      rollout: {
        input: { seed: 1 },
      },
    } as ExecutionContext;

    await preparePiRuntime({ agentDir, sessionDir }, context);
    const models = JSON.parse(
      await readFile(path.join(agentDir, "models.json"), "utf8"),
    ) as {
      providers: {
        agentrl: {
          baseUrl: string;
          api: string;
          apiKey: string;
          compat: Record<string, boolean>;
        };
      };
    };

    expect(models.providers.agentrl.baseUrl).toBe(
      "http://host.docker.internal:8000/v1",
    );
    expect(models.providers.agentrl.api).toBe("openai-completions");
    expect(models.providers.agentrl.apiKey).toBe("$AGENTRL_MODEL_API_KEY");
    expect(models.providers.agentrl.compat).toEqual({
      supportsDeveloperRole: false,
      supportsReasoningEffort: false,
    });
    expect(buildPiArguments([], "qwen2.5-coder")).toEqual([
      "--mode",
      "json",
      "--no-extensions",
      "--no-skills",
      "--no-prompt-templates",
      "--no-themes",
      "--no-context-files",
      "--model",
      "agentrl/qwen2.5-coder",
    ]);
    expect(buildTaskPrompt(context)).toContain('"seed": 1');
  });
});

