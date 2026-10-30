export type RouterTask =
  | "reply.fast"
  | "reply.careful"
  | "keywords.expand"
  | "agent.plan"
  | "agent.check"
  | "vision.read"
  | "summarize"
  | "notes.extract";

/** Where the words go: `device` stays on this machine, `local-network` on the person's own network, `cloud` leaves it. */
export type Privacy = "device" | "local-network" | "cloud";

export interface ModelEntry {
  /** e.g. "local:qwen2.5:7b", "anthropic:claude-sonnet-5-5" */
  id: string;
  provider: "local" | "groq" | "cloudflare" | "anthropic" | "openai" | "google" | "gateway";
  model: string;
  tasks: RouterTask[];
  tools: boolean;
  vision: boolean;
  privacy: Privacy;
  quality: 1 | 2 | 3 | 4 | 5;
  /** 0 = free or local */
  cost: 0 | 1 | 2 | 3;
  /** Typical time to the first token, in ms. */
  firstTokenMs: number;
}

export interface RouteHints {
  /** Only models that keep the words on this machine or network. */
  privateMode?: boolean;
  /** The person is tired: prefer the quickest answer. */
  lowEnergy?: boolean;
  /** The message is about health: prefer the best answer. */
  health?: boolean;
  needTools?: boolean;
  needVision?: boolean;
}
