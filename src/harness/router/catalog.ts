import { providerConfigs } from "@/lib/server/providers";
import type { ModelEntry, Privacy, RouterTask } from "./types";

type Env = NodeJS.ProcessEnv;

const TEXT_TASKS: RouterTask[] = ["reply.fast", "reply.careful", "keywords.expand", "agent.plan", "agent.check", "summarize", "notes.extract"];
const CAREFUL: RouterTask[] = ["agent.plan", "agent.check", "vision.read", "reply.careful", "summarize"];
const QUICK: RouterTask[] = ["reply.fast", "keywords.expand", "notes.extract"];

/**
 * Where the words go when they are sent to `url`: `device` for this machine (loopback), `local-network`
 * for the person's own network (private and link-local addresses, *.local, *.lan, or a single-label
 * name such as "nas"), and `cloud` for everything else, so private mode never trusts a tunnel or a
 * public host. An address that can't be read is `cloud`.
 */
export function localPrivacy(url: string): Privacy {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  } catch {
    return "cloud";
  }
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return "device";
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n > 255)) return "cloud";
    if (a === 127) return "device";
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return "local-network";
    return "cloud";
  }
  if (host.includes(":")) {
    // IPv6: link-local fe80::/10 and unique local fc00::/7.
    return /^fe[89ab][0-9a-f]:/.test(host) || /^f[cd][0-9a-f]{2}:/.test(host) ? "local-network" : "cloud";
  }
  if (host.endsWith(".local") || host.endsWith(".lan") || !host.includes(".")) return "local-network";
  return "cloud";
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
    const privacy = localPrivacy(env.LOCAL_LLM_URL!.trim());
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
