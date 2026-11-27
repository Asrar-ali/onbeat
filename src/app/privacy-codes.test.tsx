import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PERSONAL_CODE_HINT } from "@/components/privacy-copy";
import PrivacyPage from "./privacy/page";

afterEach(() => vi.unstubAllEnvs());

describe("/privacy and personal access codes", () => {
  it("says how a personal code is counted, in one plain sentence, only when ACCESS_CODES is set", () => {
    expect(PERSONAL_CODE_HINT).toBe("If you were given your own access code, OnBeat counts how often your code is used, for limits. It never records what you say.");
    vi.stubEnv("ACCESS_CODES", "");
    const { unmount } = render(<PrivacyPage />);
    expect(screen.queryByText(PERSONAL_CODE_HINT)).toBeNull();
    unmount();
    vi.stubEnv("ACCESS_CODES", "p01:blue-river-4821");
    render(<PrivacyPage />);
    expect(screen.getByText(PERSONAL_CODE_HINT)).toBeInTheDocument();
  });
});
