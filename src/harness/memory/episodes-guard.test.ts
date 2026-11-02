import { describe, expect, it, vi } from "vitest";

// Nothing buildEpisode writes can add a detail to the person's own lines (it only joins them), so the
// guard's refusal is shown by making it refuse.
vi.mock("@/harness/keywords/meaning-guard", () => ({ meaningGuard: vi.fn(() => ({ ok: false, reason: "number" })) }));

import { buildEpisode } from "./episodes";

describe("buildEpisode with a failing guard", () => {
  it("proposes nothing", () => {
    const lines = [
      { speaker: "user" as const, text: "My knee hurts when I stand." },
      { speaker: "user" as const, text: "It has been this way for a month." },
    ];
    expect(buildEpisode({ lines, partnerName: "Dr. Patel", at: Date.now() })).toBeNull();
  });
});
