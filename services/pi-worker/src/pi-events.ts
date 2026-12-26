export interface NormalizedModelCall {
  id: string;
  providerRequestId?: string;
  inputTokens: number;
  outputTokens: number;
  finishReason?: string;
  content: unknown;
  startedAt: string;
  completedAt: string;
}

export interface NormalizedAction {
  id: string;
  callId?: string;
  kind: string;
  name: string;
  arguments: Record<string, unknown>;
  occurredAt: string;
}

export interface NormalizedObservation {
  id: string;
  actionId?: string;
  kind: string;
  content: string;
  data: Record<string, unknown>;
  occurredAt: string;
}

export class PiEventMapper {
  readonly calls: NormalizedModelCall[] = [];
  readonly actions: NormalizedAction[] = [];
  readonly observations: NormalizedObservation[] = [];
  readonly signals: Record<string, number> = {};
  readonly unknownEventTypes = new Set<string>();

  consume(event: Record<string, unknown>, timestamp: string): void {
    const type = stringValue(event.type);
    if (type === "message_end") {
      this.#consumeMessage(event, timestamp);
      return;
    }
    if (type === "tool_execution_start") {
      this.actions.push({
        id: stringValue(event.toolCallId) || `act_${this.actions.length + 1}`,
        ...(stringValue(event.parentCallId)
          ? { callId: stringValue(event.parentCallId) }
          : {}),
        kind: "tool",
        name: stringValue(event.toolName) || "unknown",
        arguments: objectValue(event.args),
        occurredAt: timestamp,
      });
      return;
    }
    if (type === "tool_execution_end") {
      const rawResult = event.result;
      this.observations.push({
        id: `obs_${this.observations.length + 1}`,
        ...(stringValue(event.toolCallId)
          ? { actionId: stringValue(event.toolCallId) }
          : {}),
        kind: event.isError === true ? "tool_error" : "tool_result",
        content:
          typeof rawResult === "string"
            ? rawResult
            : JSON.stringify(rawResult ?? null),
        data: objectValue(rawResult),
        occurredAt: timestamp,
      });
      return;
    }
    if (type === "auto_retry_start" || type === "compaction_start") {
      this.signals[type] = (this.signals[type] ?? 0) + 1;
      return;
    }
    if (
      type === "agent_start" ||
      type === "agent_end" ||
      type === "turn_start" ||
      type === "turn_end" ||
      type === "message_start" ||
      type === "message_update" ||
      type === "session"
    ) {
      return;
    }
    this.unknownEventTypes.add(type || "unknown");
  }

  #consumeMessage(event: Record<string, unknown>, timestamp: string): void {
    const message = objectValue(event.message);
    const role = stringValue(message.role);
    const usage = objectValue(message.usage);
    const content = message.content ?? null;

    if (role === "assistant") {
      const id =
        stringValue(message.id) ||
        stringValue(event.messageId) ||
        `call_${this.calls.length + 1}`;
      this.calls.push({
        id,
        ...(stringValue(message.responseId)
          ? { providerRequestId: stringValue(message.responseId) }
          : {}),
        inputTokens: numberValue(usage.input) || numberValue(usage.input_tokens),
        outputTokens:
          numberValue(usage.output) || numberValue(usage.output_tokens),
        ...(stringValue(message.stopReason) || stringValue(message.finish_reason)
          ? {
              finishReason:
                stringValue(message.stopReason) ||
                stringValue(message.finish_reason),
            }
          : {}),
        content,
        startedAt:
          stringValue(event.messageStartedAt) ||
          stringValue(message.startedAt) ||
          timestamp,
        completedAt: timestamp,
      });
      return;
    }

    if (role === "toolResult" || role === "tool") {
      this.observations.push({
        id:
          stringValue(message.toolCallId) ||
          `obs_${this.observations.length + 1}`,
        ...(stringValue(message.toolCallId)
          ? { actionId: stringValue(message.toolCallId) }
          : {}),
        kind: message.isError === true ? "tool_error" : "tool_result",
        content:
          typeof content === "string" ? content : JSON.stringify(content ?? null),
        data: { content },
        occurredAt: timestamp,
      });
    }
  }
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

