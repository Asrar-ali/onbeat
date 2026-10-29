import { providerConfigs } from "@/lib/server/providers";
import type { ModelEntry, Privacy, RouterTask } from "./types";

type Env = NodeJS.ProcessEnv;

const TEXT_TASKS: RouterTask[] = ["reply.fast", "reply.careful", "keywords.expand", "agent.plan", "agent.check", "summarize", "notes.extract"];
const CAREFUL: RouterTask[] = ["agent.plan", "agent.check", "vision.read", "reply.careful", "summarize"];
const QUICK: RouterTask[] = ["reply.fast", "keywords.expand", "notes.extract"];

/** True for a URL that points at this machine itself. */
function isThisMachine(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}

function cloud(
  provider: ModelEntry["provider"],
  model: string,
  tasks: RouterTask[],
  quality: ModelEntry["quality"],
  cost: ModelEntry["cost"],
  firstTokenMs: number,
): ModelEntry {
  return { id: `${provider}:${model}`, provider, model, tasks, tools: true, vision: true, privacy: "cloud", quality, cost, firstTokenMs };
}

/** The models that are set up, from what the environment holds. With no local server and no key the list is empty. */
export function catalog(env: Env = process.env): ModelEntry[] {
  const entries: ModelEntry[] = [];
  const configs = providerConfigs(env);

  if (configs.local.apiKey) {
    const privacy: Privacy = isThisMachine(env.LOCAL_LLM_URL!.trim()) ? "device" : "local-network";
    entries.push({
      id: `local:${configs.local.model}`,
      provider: "local",
      model: configs.local.model,
      tasks: TEXT_TASKS,
      tools: true,
      vision: false,
      privacy,
      quality: 2,
      cost: 0,
      firstTokenMs: 600,
    });
    const visionModel = env.LOCAL_LLM_VISION_MODEL?.trim();
    if (visionModel) {
      entries.push({
        id: `local:${visionModel}`,
        provider: "local",
        model: visionModel,
        tasks: ["vision.read"],
        tools: false,
        vision: true,
        privacy,
        quality: 2,
        cost: 0,
        firstTokenMs: 1500,
      });
    }
  }

  if (configs.groq.apiKey) {
    entries.push({ ...cloud("groq", configs.groq.model, TEXT_TASKS, 3, 0, 400), vision: false });
  }
  if (configs.cloudflare.apiKey) {
    entries.push({ ...cloud("cloudflare", configs.cloudflare.model, TEXT_TASKS, 3, 0, 700), vision: false, tools: false });
  }

  if (env.ANTHROPIC_API_KEY) {
    entries.push(cloud("anthropic", "claude-sonnet-5-5", CAREFUL, 5, 3, 1200), cloud("anthropic", "claude-haiku-5-5", QUICK, 4, 1, 500));
  }
  if (env.OPENAI_API_KEY) {
    entries.push(cloud("openai", "gpt-5", CAREFUL, 5, 3, 1500), cloud("openai", "gpt-5-mini", QUICK, 4, 1, 700));
  }
  if (env.GOOGLE_GENERATIVE_AI_API_KEY) {
    entries.push(cloud("google", "gemini-2.5-pro", CAREFUL, 5, 3, 1500), cloud("google", "gemini-2.5-flash", QUICK, 4, 1, 500));
  }
  if (env.AI_GATEWAY_API_KEY) {
    entries.push(
      cloud("gateway", "anthropic/claude-sonnet-5-5", CAREFUL, 5, 3, 1300),
      cloud("gateway", "anthropic/claude-haiku-5-5", QUICK, 4, 1, 600),
    );
  }

  return entries;
}
