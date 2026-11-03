import { catalog } from "@/harness/router/light";
import { json } from "@/lib/server/guard";
import { providerIsCooling } from "@/lib/server/providers";
import { sessionSecret } from "@/lib/server/session";
import { APP_VERSION } from "@/lib/monitoring/version";

/** Every provider the router can use, in the order the health page lists them. These are ids, not models. */
const PROVIDERS = ["local", "groq", "cloudflare", "anthropic", "openai", "google", "gateway"] as const;

/**
 * For an uptime monitor: is this server able to make replies. It is the one public route (the guard
 * lets it in without a session, at a limit per address), so it says only the app's version and, for
 * each provider id, whether it is set up and whether it is cooling down after failing. It never says
 * a key, an address or a model, calls no model and reads no request. 200 when OnBeat can sign sessions
 * and at least one set-up provider is not cooling; otherwise 503, with the same body.
 */
export async function GET(): Promise<Response> {
  const set = new Set(catalog().map((entry) => entry.provider));
  const providers = PROVIDERS.map((id) => ({ id, configured: set.has(id), cooling: set.has(id) && providerIsCooling(id) }));
  const ok = sessionSecret() !== null && providers.some((p) => p.configured && !p.cooling);
  return json({ ok, version: APP_VERSION, providers }, ok ? 200 : 503);
}
