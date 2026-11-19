import { fetchWithSession } from "@/lib/session-client";
import { refusalOf, type Refusal } from "@/lib/limit-messages";
import { pauseOf } from "@/lib/limit-wording";
import { ProposalSchema, type Proposal } from "./proposal";
import type { LearnRequest } from "./protocol";

export type LearnResult = { ok: true; proposals: Proposal[] } | { ok: false; retry: boolean; reason?: Refusal };

/** Refused batches: sending the same lines again would be refused again. */
const REFUSED = new Set([400, 403, 413]);

/** Sends one batch. A busy or unreachable service is worth another try; a refused batch is not. */
export async function postLearnBatch(body: LearnRequest, fetchImpl?: typeof fetch): Promise<LearnResult> {
  let res: Response;
  try {
    res = await fetchWithSession("/api/learn", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, fetchImpl);
  } catch {
    return { ok: false, retry: true };
  }
  const refusal = await refusalOf(res);
  // Learning runs quietly in the background: with the day's allowance used or the helper off, sending again today would be refused again.
  if (refusal === "daily_cap" || refusal === "paused") return { ok: false, retry: false, reason: refusal };
  // The model's own daily allowance is used up: the same batch would fail again until later today.
  if ((await pauseOf(res))?.reason === "daily") return { ok: false, retry: false, reason: "daily_cap" };
  if (REFUSED.has(res.status)) return { ok: false, retry: false };
  if (!res.ok) return { ok: false, retry: true };
  const data = (await res.json().catch(() => null)) as { proposals?: unknown } | null;
  if (!data || !Array.isArray(data.proposals)) return { ok: false, retry: true };
  return {
    ok: true,
    proposals: data.proposals.flatMap((p) => {
      const r = ProposalSchema.safeParse(p);
      return r.success ? [r.data] : [];
    }),
  };
}
