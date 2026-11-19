import { unavailable } from "@/lib/server/unavailable";
import { AllProvidersFailedError, createCooldown, providerConfigs, providerOrder, streamCompletion } from "@/lib/server/providers";
import { checkReply, claimCheckEndpoint } from "@/lib/server/claim-check";
import { filterReplies } from "@/lib/server/claim-filter";
import { compatibleOrder, logRoute, rankedFor, routeHints } from "@/harness/router/light";
import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { buildMessages } from "@/lib/suggest/prompt";
import { SuggestRequestSchema } from "@/lib/suggest/protocol";
import { routeFor } from "@/harness/packs/packs";

const MAX_BODY_CHARS = 16_000;
const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
// Remembers which provider answered 429 so the next requests skip it until it recovers.
const cooldown = createCooldown();
// Remembers which provider's model is gone (decommissioned or unknown), so the next requests skip it for 10 minutes.
const deadModels = createCooldown();
// Remembers a 429 from the claim check, so replies pass unchecked until it recovers.
const claimCheckCooldown = createCooldown();

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!limiter.check(clientIp(request))) return json({ error: "rate_limited" }, 429);

  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) return json({ error: "too_large" }, 413);

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const parsed = SuggestRequestSchema.safeParse(data);
  if (!parsed.success) return json({ error: "invalid_request" }, 400);

  const configs = providerConfigs();
  // The router decides which models may answer and in what order; with only local, Groq and Cloudflare set up
  // that is local first, then Groq, then Cloudflare. Replies stream, so only the OpenAI-compatible ones can be used.
  // A careful situation (doctor, physio, pharmacy, front desk) is answered by the stronger model: reply.careful.
  const { task, health } = routeFor(parsed.data.pack);
  const ranked = rankedFor(task, process.env, cooldown, { health });
  let order = compatibleOrder(ranked);
  // A retry after an unusable answer starts with the other cloud provider (still only among the allowed ones).
  if (parsed.data.preferProvider) order = providerOrder(configs, parsed.data.preferProvider).filter((id) => order.includes(id));
  const started = Date.now();

  try {
    const { provider, deltas } = await streamCompletion(buildMessages(parsed.data), {
      order,
      configs,
      cooldown,
      deadModels,
      signal: request.signal,
    });
    logRoute(task, ranked.find((e) => e.provider === provider) ?? null, Date.now() - started, provider === order[0] ? "ok" : "fallback");
    const body = parsed.data;
    // The reply check may call a cloud model; private mode keeps the words on this machine, so it checks only against a local one.
    const output =
      process.env.CLAIM_CHECK === "on" && !(routeHints().privateMode && !claimCheckEndpoint().local)
        ? filterReplies(deltas, (reply) =>
            checkReply(
              { reply, notes: body.notes.map((n) => n.text), partnerSaid: body.partnerSaid, typed: body.typed, contextLine: body.contextLine, phrases: body.examples },
              { ...claimCheckEndpoint(), cooldown: claimCheckCooldown },
            ),
          )
        : deltas;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { value, done } = await output.next();
          if (done) controller.close();
          else controller.enqueue(encoder.encode(value));
        } catch (err) {
          // Surface a mid-stream provider failure as a stream error rather than a clean
          // end, so the client can tell a truncated reply from a complete one.
          controller.error(err);
        }
      },
      async cancel() {
        await output.return(undefined);
      },
    });
    // Request content is never logged.
    return new Response(stream, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "x-onbeat-provider": provider,
      },
    });
  } catch (err) {
    if (err instanceof AllProvidersFailedError) {
      logRoute(task, null, Date.now() - started, "fail");
      return unavailable(err);
    }
    throw err;
  }
}
