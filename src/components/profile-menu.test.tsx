import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MenuAction } from "./more-menu";
import { ProfileMenu } from "./profile-menu";

const base = {
  profiles: [{ id: "p1", name: "Tom", createdAt: 1 }],
  activeId: "p1",
  demoName: null,
  onSwitch: vi.fn(),
  onNotes: vi.fn(),
  onNew: vi.fn(),
  onExport: vi.fn(),
  onImport: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onDemo: vi.fn(),
};

describe("ProfileMenu on a phone", () => {
  it("offers the entries a wider bar keeps under More at the top of its sheet, and runs the one picked", async () => {
    const onAsk = vi.fn();
    const extras: MenuAction[] = [
      { id: "ask", label: "Ask OnBeat", icon: <span />, onSelect: onAsk },
      { id: "read", label: "Read a letter or form", icon: <span />, onSelect: vi.fn() },
    ];
    render(<ProfileMenu {...base} compact extras={extras} />);
    await userEvent.click(screen.getByRole("button", { name: "Tom" }));
    const sheet = screen.getByRole("dialog", { name: "Tom" });
    const names = [...sheet.querySelectorAll("button")].map((b) => b.textContent?.trim());
    expect(names.indexOf("Ask OnBeat")).toBeGreaterThanOrEqual(0);
    expect(names.indexOf("Ask OnBeat")).toBeLessThan(names.indexOf("Your notes"));
    await userEvent.click(screen.getByRole("button", { name: "Ask OnBeat" }));
    expect(onAsk).toHaveBeenCalledTimes(1);
  });

  it("says in its name that something is going on behind it", () => {
    render(<ProfileMenu {...base} compact note="sharing on their phone" />);
    expect(screen.getByRole("button", { name: "Tom, sharing on their phone" })).toBeInTheDocument();
  });

  it("keeps the plain name when there is nothing to say", () => {
    render(<ProfileMenu {...base} compact />);
    expect(screen.getByRole("button", { name: "Tom" })).toBeInTheDocument();
  });
});
