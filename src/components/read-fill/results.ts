import type { AgentEvent, ProposedAction } from "@/harness/agent/types";
import type { DocumentReadResult, FieldProposal, FormExtractResult, FormField, FormFillResult } from "@/harness/tools/document-schemas";

export interface ReadFillResults {
  /** The plain-language reading, once the agent has given it. */
  read?: DocumentReadResult;
  fields?: FormField[];
  proposals?: FieldProposal[];
  /** What the agent said in words. */
  said: string;
  /** Actions waiting for the person's yes (the agent wants to hand something to one of their apps). */
  waiting: { action: ProposedAction; token: string }[];
  /** Handed to the person's own apps after a yes. */
  receipts: Extract<AgentEvent, { t: "receipt" }>[];
  /** Why the agent stopped, if it did. */
  stop?: Extract<AgentEvent, { t: "stop" }>;
}

/** What the screen shows, read from the agent's events. A later result of the same tool replaces an earlier one. */
export function readResults(events: AgentEvent[]): ReadFillResults {
  const out: ReadFillResults = { said: "", waiting: [], receipts: [] };
  const toolOf = new Map<string, string>();
  const answered = new Set<string>();
  for (const e of events) {
    switch (e.t) {
      case "text":
        out.said += e.delta;
        break;
      case "tool_call":
        toolOf.set(e.id, e.tool);
        break;
      case "needs_approval":
        out.waiting.push({ action: e.action, token: e.token });
        break;
      case "tool_result": {
        answered.add(e.id);
        if (!e.ok) break;
        const tool = toolOf.get(e.id);
        if (tool === "document.read") out.read = e.result as DocumentReadResult;
        else if (tool === "form.extract") out.fields = (e.result as FormExtractResult).fields;
        else if (tool === "form.fill") out.proposals = (e.result as FormFillResult).proposals;
        break;
      }
      case "receipt":
        out.receipts.push(e);
        answered.add(e.actionId);
        break;
      case "stop":
        out.stop = e;
        break;
    }
  }
  out.waiting = out.waiting.filter((w) => !answered.has(w.action.id));
  return out;
}

/** Each field with its proposal; a field the agent said nothing about is one to ask. */
export function proposalFor(field: FormField, proposals: FieldProposal[] | undefined): FieldProposal {
  return (
    proposals?.find((p) => p.fieldId === field.id) ?? {
      fieldId: field.id,
      label: field.label,
      value: "",
      source: "ask",
      question: `What should I write for "${field.label}"?`,
    }
  );
}
