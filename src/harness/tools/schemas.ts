import { z } from "zod";
import { SCRIPT_LIMITS } from "@/harness/scripts/limits";

/**
 * The arguments of the core tools. Shared by the server (which checks every call the model makes)
 * and the browser (which runs the client tools), so the two never disagree.
 */

export const NotesSearchArgs = z.object({ query: z.string().trim().min(1).max(200) });

export const NotesProposeArgs = z.object({
  text: z.string().trim().min(1).max(500),
  kind: z.enum(["person", "place", "routine", "preference", "about-me"]).default("about-me"),
});

export const PhraseSaveArgs = z.object({ text: z.string().trim().min(1).max(200) });

export const SkillLoadArgs = z.object({ name: z.string().trim().min(1).max(60) });

export const MessageDraftArgs = z.object({
  text: z.string().trim().min(1).max(1000),
  to: z.string().trim().max(80).optional(),
});

export const ScriptPrepareArgs = z.object({
  title: z.string().trim().min(1).max(SCRIPT_LIMITS.title),
  lines: z.array(z.string().trim().min(1).max(SCRIPT_LIMITS.step)).min(1).max(SCRIPT_LIMITS.steps),
});

export const HandoffShareArgs = z.object({
  kind: z.enum(["share", "sms", "email", "call", "print"]),
  title: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(2000),
  /** A phone number for sms and call, an email address for email. */
  to: z.string().trim().max(120).optional(),
});

/** The tools the browser runs, by name. */
export const CLIENT_TOOL_ARGS = {
  "notes.search": NotesSearchArgs,
  "notes.propose": NotesProposeArgs,
  "phrase.save": PhraseSaveArgs,
  "script.prepare": ScriptPrepareArgs,
} as const;

export type ClientToolName = keyof typeof CLIENT_TOOL_ARGS;
