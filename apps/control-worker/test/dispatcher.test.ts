import { describe, expect, it } from "vitest";
import { OutboxDispatcher } from "../src/dispatcher.js";

describe("OutboxDispatcher", () => {
  it("publishes before acknowledging", async () => {
    const calls: string[] = [];
    const dispatcher = new OutboxDispatcher(
      {
        async claim() {
          calls.push("claim");
          return {
            id: "out_1",
            kind: "rollout",
            payload: { rolloutId: "rol_1" },
            createdAt: new Date(0).toISOString(),
          };
        },
        async acknowledge() {
          calls.push("ack");
        },
      },
      {
        async publish() {
          calls.push("publish");
        },
      },
    );

    await expect(dispatcher.dispatchOnce()).resolves.toBe(true);
    expect(calls).toEqual(["claim", "publish", "ack"]);
  });
});

