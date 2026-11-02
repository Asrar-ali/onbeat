import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OpeningAsk } from "./opening-ask";

describe("OpeningAsk", () => {
  it("says Ask OnBeat is opening and holds focus until the screen is there", () => {
    render(<OpeningAsk />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Opening Ask OnBeat…");
    expect(status).toHaveFocus();
  });
});
