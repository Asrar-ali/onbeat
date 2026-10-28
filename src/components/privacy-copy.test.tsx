import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HISTORY_TURNS } from "@/lib/suggest/request";
import { REPLIES_HINT } from "./privacy-copy";
import { PrivacySheet } from "./privacy-sheet";
import { WhatLeavesDevice } from "./what-leaves-device";

describe("what a reply request sends, in words", () => {
  it("says the recent conversation, the saved phrases and when requests are made", () => {
    expect(REPLIES_HINT).toContain(`last ${HISTORY_TURNS} turns`);
    expect(REPLIES_HINT).toMatch(/both of you|both speakers/);
    expect(REPLIES_HINT).toMatch(/saved phrases/);
    expect(REPLIES_HINT).toMatch(/style examples/);
    expect(REPLIES_HINT).toMatch(/while the other person talks and while you type/);
    // The situation line sent with each request.
    expect(REPLIES_HINT).toMatch(/day and time of day/);
    expect(REPLIES_HINT).toMatch(/place/);
    expect(REPLIES_HINT).toMatch(/name of the person you are talking with/);
  });

  it("is the same text in Settings and in the sheet before the first Listen", () => {
    const { unmount } = render(<WhatLeavesDevice />);
    expect(screen.getByText(REPLIES_HINT)).toBeInTheDocument();
    unmount();
    render(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={() => {}} onClose={() => {}} />);
    expect(screen.getByText(REPLIES_HINT)).toBeInTheDocument();
  });

  it("the sheet says the two choices send words or sound", () => {
    render(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/send words or sound to other services/)).toBeInTheDocument();
  });
});
