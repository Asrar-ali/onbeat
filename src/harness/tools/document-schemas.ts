import { z } from "zod";

/** The arguments and results of the document tools. Shared by the server and the read-and-fill screen. */

export const FIELD_KINDS = ["text", "date", "choice", "check"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** Longest plain-language summary, in words, and longest sentence in it. */
export const PLAIN_MAX_WORDS = 120;
export const PLAIN_MAX_SENTENCE_WORDS = 25;
export const MAX_FIELDS = 40;

export const DocumentReadArgs = z.object({
  plain: z.string().trim().min(1).max(1200),
  keyPoints: z.array(z.string().trim().min(1).max(240)).max(6).default([]),
  deadlines: z.array(z.string().trim().min(1).max(160)).max(5).default([]),
});
export type DocumentReadResult = z.infer<typeof DocumentReadArgs> & {
  /** Present (true) when sentences, points or dates were left out because the document does not say them. */
  leftOut?: true;
};

export const FormExtractArgs = z.object({
  fields: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(160),
        kind: z.enum(FIELD_KINDS).default("text"),
        options: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
      }),
    )
    .min(1)
    .max(MAX_FIELDS),
});

export interface FormField {
  id: string;
  label: string;
  kind: FieldKind;
  options?: string[];
}
export interface FormExtractResult {
  fields: FormField[];
}

export const FormFillArgs = z.object({
  proposals: z
    .array(
      z.object({
        fieldId: z.string().trim().min(1).max(20),
        /** The field's label as form_extract gave it. */
        label: z.string().trim().max(160).optional(),
        /** Empty when the answer is not in the notes. */
        value: z.string().trim().max(400).default(""),
        /** The id of the note the value comes from, or "ask". */
        source: z.string().trim().min(1).max(100).default("ask"),
      }),
    )
    .min(1)
    .max(MAX_FIELDS),
});

export interface FieldProposal {
  fieldId: string;
  label: string;
  /** Empty for "ask". */
  value: string;
  /** The note it comes from, or "ask". */
  source: string;
  /** The question to put to the person when source is "ask". */
  question?: string;
}
export interface FormFillResult {
  proposals: FieldProposal[];
}
