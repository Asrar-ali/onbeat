import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import NotFound from "./not-found";

describe("the not-found page", () => {
  it("says so in plain words and gives one big way back", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "We can't find that page" })).toBeInTheDocument();
    const back = screen.getByRole("link", { name: "Back to OnBeat" });
    expect(back).toHaveAttribute("href", "/");
    expect(back).toHaveClass("min-h-12");
    expect(screen.queryByText(/Draft/)).toBeNull();
  });
});
