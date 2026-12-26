#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const workdir = process.env.AGENTRL_WORKDIR;
if (!workdir) {
  throw new Error("AGENTRL_WORKDIR is required");
}

const now = () => new Date().toISOString();
const emit = (event) => {
  process.stdout.write(`${JSON.stringify({ ...event, timestamp: now() })}\n`);
};

emit({
  type: "message_end",
  message: {
    id: "msg_smoke_1",
    role: "assistant",
    usage: { input: 10, output: 12 },
    content: [{ type: "text", text: "Inspecting calculator.py" }],
  },
});
emit({
  type: "tool_execution_start",
  toolCallId: "tool_smoke_1",
  toolName: "read",
  args: { path: "calculator.py" },
});
const calculatorPath = path.join(workdir, "calculator.py");
const original = await readFile(calculatorPath, "utf8");
emit({
  type: "tool_execution_end",
  toolCallId: "tool_smoke_1",
  result: { content: original },
});

emit({
  type: "tool_execution_start",
  toolCallId: "tool_smoke_2",
  toolName: "edit",
  args: { path: "calculator.py" },
});
const repaired = original.replace("return left // right", "return left / right");
await writeFile(calculatorPath, repaired, "utf8");
emit({
  type: "tool_execution_end",
  toolCallId: "tool_smoke_2",
  result: { changed: original !== repaired },
});
emit({ type: "agent_end" });

