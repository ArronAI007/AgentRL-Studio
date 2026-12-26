import { describe, expect, it } from "vitest";
import { runHarnessCommand } from "../src/index.js";

describe("runHarnessCommand", () => {
  it("returns stdout and streams complete JSONL lines", async () => {
    const lines: string[] = [];
    const result = await runHarnessCommand(
      {
        executable: process.execPath,
        args: [
          "-e",
          'console.log(JSON.stringify({type:"one"})); console.error("warn")',
        ],
        cwd: process.cwd(),
        env: process.env,
        timeoutMs: 5000,
      },
      (line) => lines.push(line),
    );

    expect(result.exitCode).toBe(0);
    expect(lines).toEqual(['{"type":"one"}']);
    expect(result.stderr).toContain("warn");
  });
});

