import type { LanguageModel } from "ai";
import { completeText, languageModel, rankedFor, type ModelEntry, type RouteHints } from "@/harness/router";
import type { ChatMessage } from "@/lib/suggest/prompt";
import { createCooldown, providerConfigs } from "@/lib/server/providers";

/** Remembers which provider answered 429, across turns, so the next turns try it last. */
export const agentCooldown = createCooldown();

export interface AgentBackends {
  /** Tool-calling models for agent.plan, best first. */
  models: { entry: ModelEntry; model: LanguageModel }[];
  /** One whole answer from the agent.check models (the health checker). */
  ask(messages: ChatMessage[], signal?: AbortSignal): Promise<string>;
}

/** True only outside a production build, with AGENT_MOCK=1: the scripted model for end-to-end tests. */
function mocked(env: NodeJS.ProcessEnv): boolean {
  return process.env.NODE_ENV !== "production" && env.NODE_ENV !== "production" && env.AGENT_MOCK === "1";
}

/** The models a turn may use, from the router (or the scripted one in tests). */
export async function agentBackends(env: NodeJS.ProcessEnv, hints: RouteHints): Promise<AgentBackends> {
  if (mocked(env)) {
    const { MOCK_ENTRY, scriptedModel } = await import("./mock");
    return { models: [{ entry: MOCK_ENTRY, model: scriptedModel() }], ask: async () => "ok" };
  }
  const plan = rankedFor("agent.plan", env, agentCooldown, { ...hints, needTools: true });
  const check = rankedFor("agent.check", env, agentCooldown, hints);
  return {
    models: plan.map((entry) => ({ entry, model: languageModel(entry, env) })),
    async ask(messages, signal) {
      const { text } = await completeText("agent.check", messages, {
        entries: check,
        env,
        configs: providerConfigs(env),
        cooldown: agentCooldown,
        signal,
        maxTokens: 8,
        temperature: 0,
      });
      return text;
    },
  };
}
