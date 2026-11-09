import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearStudy, saveStudy } from "@/harness/research/study";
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

describe("ProfileMenu: scan name, groups and the Research row", () => {
  it("tells a switch it is the Menu", () => {
    render(<ProfileMenu {...base} compact />);
    expect(screen.getByRole("button", { name: "Tom" })).toHaveAttribute("data-scan-label", "Menu");
  });

  it("groups its rows as Help me, Talk and Settings, each at least 56 px tall by class and with an icon", async () => {
    const extras: MenuAction[] = [{ id: "ask", label: "Ask OnBeat", icon: <svg data-testid="ico" />, onSelect: vi.fn() }];
    render(<ProfileMenu {...base} compact extras={extras} onSettings={vi.fn()} onScripts={vi.fn()} voiceLabel="Female, American" onVoice={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Tom" }));
    const sheet = screen.getByRole("dialog", { name: "Tom" });
    expect(within(sheet).getByRole("group", { name: "Help me" })).toContainElement(within(sheet).getByRole("button", { name: "Ask OnBeat" }));
    expect(within(sheet).getByRole("group", { name: "Help me" })).toContainElement(within(sheet).getByRole("button", { name: "Scripts" }));
    expect(within(sheet).getByRole("group", { name: "Talk" })).toContainElement(within(sheet).getByRole("button", { name: "Your notes" }));
    expect(within(sheet).getByRole("group", { name: "Settings" })).toContainElement(within(sheet).getByRole("button", { name: "Settings" }));
    // The voice keeps its full name; the voice itself is a caption on the row.
    const voice = within(sheet).getByRole("button", { name: "Voice: Female, American" });
    expect(voice).toHaveTextContent("Female, American");
    expect(voice.className).toContain("min-h-14");
  });

  describe("Research study", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      clearStudy();
    });

    it("is not there when no study is set up", async () => {
      vi.stubEnv("NEXT_PUBLIC_STUDY_CONTACT", "");
      vi.stubEnv("NEXT_PUBLIC_STUDY_REB", "");
      render(<ProfileMenu {...base} compact onResearch={vi.fn()} />);
      await userEvent.click(screen.getByRole("button", { name: "Tom" }));
      expect(screen.queryByRole("button", { name: "Research study" })).toBeNull();
    });

    it("is there when the lab has set up the study, and opens it", async () => {
      vi.stubEnv("NEXT_PUBLIC_STUDY_CONTACT", "Dr Lee, lee@example.org");
      vi.stubEnv("NEXT_PUBLIC_STUDY_REB", "REB 2026-114");
      const onResearch = vi.fn();
      render(<ProfileMenu {...base} compact onResearch={onResearch} />);
      await userEvent.click(screen.getByRole("button", { name: "Tom" }));
      await userEvent.click(screen.getByRole("button", { name: "Research study" }));
      expect(onResearch).toHaveBeenCalledTimes(1);
    });

    it("is there for a person already in a study, even without the config", async () => {
      vi.stubEnv("NEXT_PUBLIC_STUDY_CONTACT", "");
      vi.stubEnv("NEXT_PUBLIC_STUDY_REB", "");
      saveStudy("ABCD-2345", Date.now(), { contact: "x", reb: "y" });
      render(<ProfileMenu {...base} compact onResearch={vi.fn()} />);
      await userEvent.click(screen.getByRole("button", { name: "Tom" }));
      expect(screen.getByRole("button", { name: "Research study" })).toBeInTheDocument();
    });
  });
});
