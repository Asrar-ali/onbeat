import type { z } from "zod";
import type { ToolContext, ToolDef } from "@/harness/agent/types";
import { identityValueBacked } from "@/lib/suggest/guard";
import { ToolError } from "./core";
import {
  DocumentReadArgs,
  FormExtractArgs,
  FormFillArgs,
  PLAIN_MAX_SENTENCE_WORDS,
  PLAIN_MAX_WORDS,
  type DocumentReadResult,
  type FieldProposal,
  type FormExtractResult,
  type FormFillResult,
} from "./document-schemas";
import { registerTool } from "./registry";

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim());

const documentRead: ToolDef<z.infer<typeof DocumentReadArgs>, DocumentReadResult> = {
  name: "document.read",
  description: `Give the person a plain-language reading of a letter or form: ${PLAIN_MAX_WORDS} words or fewer in short sentences, the key points and any deadlines. Say only what the document says. It is read aloud to them.`,
  tier: "draft",
  where: "server",
  args: DocumentReadArgs,
  async run(args) {
    const n = words(args.plain);
    if (n > PLAIN_MAX_WORDS) throw new ToolError(`The reading is ${n} words long. Keep it to ${PLAIN_MAX_WORDS} words or fewer.`);
    const long = sentencesOf(args.plain).find((s) => words(s) > PLAIN_MAX_SENTENCE_WORDS);
    if (long) throw new ToolError(`A sentence is too long to read aloud easily. Use sentences of ${PLAIN_MAX_SENTENCE_WORDS} words or fewer.`);
    return args;
  },
  summary: () => "Read the document in plain words.",
};

const formExtract: ToolDef<z.infer<typeof FormExtractArgs>, FormExtractResult> = {
  name: "form.extract",
  description:
    "List the fields a form asks the person to fill in, in order. kind is text, date, choice (give the options) or check (a yes/no box). Only fields the form really has. Ids are given back.",
  tier: "draft",
  where: "server",
  args: FormExtractArgs,
  async run(args) {
    return {
      fields: args.fields.map((f, i) => {
        // A choice needs something to choose from.
        const options = f.kind === "choice" && f.options && f.options.length >= 2 ? f.options : undefined;
        const kind = f.kind === "choice" && !options ? "text" : f.kind;
        return { id: `f${i + 1}`, label: f.label, kind, ...(options ? { options } : {}) };
      }),
    };
  },
  summary: (a) => `List ${a.fields.length} fields in the form.`,
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The value written in the note as whole words (any case, any punctuation). */
function containedIn(note: string, value: string): boolean {
  const v = norm(value);
  return v.length >= 2 && ` ${norm(note)} `.includes(` ${v} `);
}

type IdentityTopic = "birth" | "phone" | "address";

/** A field about the person's own birth date, phone or address. Email is not one of these. */
function identityTopic(label: string): IdentityTopic | null {
  if (/e-?mail/i.test(label)) return null;
  if (/\b(?:date of birth|birth ?date|birthday|dob|born)\b/i.test(label)) return "birth";
  if (/\b(?:phone|telephone|cell|mobile)\b/i.test(label)) return "phone";
  if (/\b(?:address|street)\b/i.test(label)) return "address";
  return null;
}

/** A field about someone else (a doctor, an emergency contact): the person's own details don't go there. */
const SOMEONE_ELSE = /\b(?:emergency|contact|doctor|physician|gp|employer|work|fax|spouse|partner|parent|guardian|next of kin|caregiver|carer|reference|witness|pharmacy|clinic)\b/i;

/** True when `note` backs `value` for a field with this label. */
function backs(note: { text: string }, value: string, label: string): boolean {
  const topic = identityTopic(label);
  if (topic) return !SOMEONE_ELSE.test(label) && identityValueBacked(topic, note.text, value);
  // The person's birth date or phone number never lands in a field that isn't about it.
  if (identityValueBacked("birth", note.text, value) || identityValueBacked("phone", note.text, value)) return false;
  return containedIn(note.text, value);
}

const ask = (fieldId: string, label: string): FieldProposal => ({
  fieldId,
  label,
  value: "",
  source: "ask",
  question: label ? `What should I write for "${label}"?` : "What should I write here?",
});

const formFill: ToolDef<z.infer<typeof FormFillArgs>, FormFillResult> = {
  name: "form.fill",
  description:
    "Propose an answer for each form field from the person's notes. Give the field id and label from form_extract, the value exactly as the note says it, and the note id as source. If no note has the answer, leave the value empty and set source to ask: never guess. The person approves every field.",
  tier: "draft",
  where: "server",
  args: FormFillArgs,
  async run(args, ctx: ToolContext) {
    const seen = new Set<string>();
    const proposals: FieldProposal[] = [];
    for (const p of args.proposals) {
      if (seen.has(p.fieldId)) continue;
      seen.add(p.fieldId);
      const label = p.label ?? "";
      // Without the field's label the identity checks can't tell whose birth date or phone this is.
      if (!p.value || p.source === "ask" || !label) {
        proposals.push(ask(p.fieldId, label));
        continue;
      }
      // The note the model named first, then any other note that says it: the model may not know the ids.
      const named = ctx.notes.find((n) => n.id === p.source);
      const note = [...(named ? [named] : []), ...ctx.notes.filter((n) => n !== named)].find((n) => backs(n, p.value, label));
      proposals.push(note ? { fieldId: p.fieldId, label, value: p.value, source: note.id } : ask(p.fieldId, label));
    }
    return { proposals };
  },
  summary: (a) => `Suggest answers for ${a.proposals.length} fields, from your notes.`,
};

const DOCUMENT_TOOLS = [documentRead, formExtract, formFill];

/** Registers the document tools. Safe to call more than once. */
export function registerDocumentTools(): void {
  for (const t of DOCUMENT_TOOLS) registerTool(t);
}
