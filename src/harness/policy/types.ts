import type { ReviewLine } from "./lines";

/**
 * How much a tool can change. `read` looks, `draft` writes text the person sees, `local` changes the
 * person's own data (reversible), `external` reaches someone else (it only ever hands off to the
 * person's own apps). Nothing irreversible exists in this round.
 */
export type RiskTier = "read" | "draft" | "local" | "external";

/** What the person lets OnBeat do without asking, per tier. `external` always asks and has no entry. */
export type StandingPolicy = Record<Exclude<RiskTier, "external">, "auto" | "ask">;

export const DEFAULT_POLICY: StandingPolicy = { read: "auto", draft: "auto", local: "ask" };

/** An action waiting for the person's yes. `summary` is plain language, shown on the approval card. */
export interface ProposedAction {
  id: string;
  tool: string;
  args: unknown;
  tier: RiskTier;
  summary: string;
  /** Everything that will go out (recipient, title, the whole text). The approval card must show it. */
  preview: string;
  /**
   * For words the person will save or say: each line, tagged with where it came from. The card shows
   * them as a checklist; only the person's own lines start ticked.
   */
  items?: ReviewLine[];
  /** Some of the words came from a document or another person: the card says so before anything else. */
  warned?: boolean;
  /** A short plain sentence the card shows above the lines (not speakable). */
  note?: string;
}

/** The person's yes, sent back with the next turn. `token` is the one the server gave with the action. */
export interface ApprovalGrant {
  actionId: string;
  token: string;
  /** For an action with items: the lines the person kept, in order, by their place in `items`, with the new words if they edited one. */
  kept?: KeptLine[];
}

/** A line the person kept on the card: which proposed line (0-based), and its words if they changed them. */
export interface KeptLine {
  i: number;
  text?: string;
}
