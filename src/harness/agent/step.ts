import { streamText, tool, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import { listTools, modelToolName } from "@/harness/tools/registry";
import type { AgentEvent } from "./types";

/** A tool call as the model made it. `invalid` when the tool doesn't exist or the input didn't fit. */
export interface ModelCall {
  id: string;
  modelName: string;
  input: unknown;
  invalid: boolean;
}

export interface StepOutcome {
  text: string;
  calls: ModelCall[];
  finishReason: string;
  outputTokens: number;
}

export class StepAborted extends Error {}

/** Every registered tool, described to the model with no `execute`: the runtime runs them, through the gate. */
export function modelTools(): ToolSet {
  const tools: ToolSet = {};
  for (const t of listTools()) tools[modelToolName(t.name)] = tool({ description: t.description, inputSchema: t.args });
  return tools;
}

/**
 * One model call. Text deltas are yielded as they arrive; tool calls are collected, not run.
 * Throws the provider's error (mid-stream too), or StepAborted when the signal fires.
 */
export async function* runStep(
  model: LanguageModel,
  input: { instructions: string; messages: ModelMessage[]; tools: ToolSet; maxOutputTokens: number; signal?: AbortSignal },
): AsyncGenerator<AgentEvent, StepOutcome> {
  const result = streamText({
    model,
    instructions: input.instructions,
    messages: input.messages,
    tools: input.tools,
    maxOutputTokens: input.maxOutputTokens,
    maxRetries: 0,
    abortSignal: input.signal,
    // The default prints the error, and a provider's error can echo the request. Errors arrive in the stream instead.
    onError: () => {},
  });

  const out: StepOutcome = { text: "", calls: [], finishReason: "other", outputTokens: 0 };
  for await (const part of result.fullStream) {
    switch (part.type) {
      case "text-delta":
        out.text += part.text;
        if (part.text) yield { t: "text", delta: part.text };
        break;
      case "tool-call":
        out.calls.push({ id: part.toolCallId, modelName: part.toolName, input: part.input, invalid: part.invalid === true });
        break;
      case "finish-step":
        out.outputTokens += part.usage.outputTokens ?? 0;
        break;
      case "finish":
        out.finishReason = part.finishReason;
        break;
      case "abort":
        throw new StepAborted();
      case "error":
        throw part.error instanceof Error ? part.error : new Error("The model failed");
    }
  }
  if (input.signal?.aborted) throw new StepAborted();
  // A provider that reports no usage is charged by length, so the budget still ends a runaway turn.
  if (!out.outputTokens) out.outputTokens = Math.ceil((out.text.length + JSON.stringify(out.calls.map((c) => c.input)).length) / 4);
  return out;
}
