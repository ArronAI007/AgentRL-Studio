import { describe, expect, it } from "vitest";
import { PiEventMapper } from "../src/pi-events.js";

describe("PiEventMapper", () => {
  it("maps model calls, tools and tool results into platform records", () => {
    const mapper = new PiEventMapper();
    const at = "2026-01-01T00:00:00.000Z";
    mapper.consume(
      {
        type: "message_end",
        message: {
          role: "assistant",
          id: "msg_1",
          usage: {
            input: 20,
            output: 8,
            cost: { total: 0.012 },
          },
          content: [{ type: "text", text: "Running tests" }],
        },
      },
      at,
    );
    mapper.consume(
      {
        type: "tool_execution_start",
        toolCallId: "tool_1",
        toolName: "bash",
        args: { command: "python -m pytest" },
      },
      at,
    );
    mapper.consume(
      {
        type: "tool_execution_end",
        toolCallId: "tool_1",
        result: { output: "1 passed" },
        durationMs: 35,
      },
      at,
    );

    expect(mapper.calls[0]?.inputTokens).toBe(20);
    expect(mapper.actions[0]?.name).toBe("bash");
    expect(mapper.observations[0]?.actionId).toBe("tool_1");
    expect(mapper.costUsd).toBeCloseTo(0.012);
    expect(mapper.toolMs).toBe(35);
  });
});
