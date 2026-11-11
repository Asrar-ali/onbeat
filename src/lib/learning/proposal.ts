// What the browser reads back from the learn route, and the limits it keeps to. Apart from protocol.ts (the request
// schema, server only) and written with zod/mini, so the first page loads a few KB of schema library, not all of it.
import * as z from "zod/mini";
import { NOTE_MAX } from "@/lib/profiles/notes";

export const LEARN_LINES_MAX = 40;
export const LEARN_LINE_MAX = 500;
/** The pinned about-me note plus up to 8 related notes. */
export const LEARN_NOTES_MAX = 9;
export const PROPOSALS_MAX = 5;

export const Kind = z.enum(["person", "place", "routine", "preference", "about-me"]);

export const ProposalSchema = z.object({
  action: z.enum(["add", "edit"]),
  kind: Kind,
  name: z.optional(z.string().check(z.maxLength(60))),
  text: z.string().check(z.minLength(1), z.maxLength(NOTE_MAX)),
  noteId: z.optional(z.string()),
  lineIds: z.array(z.string()).check(z.minLength(1), z.maxLength(LEARN_LINES_MAX)),
});

export type Proposal = z.infer<typeof ProposalSchema>;
