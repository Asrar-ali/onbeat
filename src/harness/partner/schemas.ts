import { z } from "zod";
import { CODE_PATTERN, PUBLISH_BATCH_MAX } from "./protocol";

/** The request bodies the routes accept. Server only: the browser side sends plain objects. */

const HostEvent = z
  .object({
    t: z.enum(["caption", "spoken", "typing", "paused"]),
    text: z.string().max(20_000).optional(),
  })
  // "paused" says only that off the record is on or off.
  .refine((e) => e.t !== "paused" || e.text === "on" || e.text === "off");

const Code = z.string().regex(CODE_PATTERN);
const Token = z.string().min(16).max(64);

export const HostBody = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create") }),
  z.object({ op: z.literal("publish"), code: Code, hostToken: Token, events: z.array(HostEvent).min(1).max(PUBLISH_BATCH_MAX) }),
  z.object({ op: z.literal("end"), code: Code, hostToken: Token }),
]);

export const PartnerBody = z.object({ text: z.string().max(5_000) });
