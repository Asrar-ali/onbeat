import type { PauseReason } from "@/lib/limit-wording";
import type { AllProvidersFailedError } from "./providers";

/**
 * The 503 for "no model answered". It says why in `reason` ("minute" or "daily" for a provider's rate
 * limit, "busy" otherwise) and how long to wait in `retryAfterSec`, so the screen can tell the person
 * calmly when to try again. Nothing from the request or the provider's error text goes in.
 */
export function unavailable(err: AllProvidersFailedError): Response {
  const limit = err.limit;
  const reason: PauseReason = limit?.kind ?? "busy";
  const retryAfterSec = limit ? Math.max(1, Math.ceil(limit.retryAfterMs / 1000)) : undefined;
  return Response.json(
    { error: "unavailable", reason, ...(retryAfterSec ? { retryAfterSec } : {}) },
    { status: 503, headers: { "cache-control": "no-store", ...(retryAfterSec ? { "retry-after": String(retryAfterSec) } : {}) } },
  );
}
