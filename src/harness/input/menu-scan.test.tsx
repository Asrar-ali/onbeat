import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmergencyButton } from "@/components/emergency-card";
import { FloorBar } from "@/components/floor-bar";
import { MoreMenu } from "@/components/more-menu";
import { ProfileMenu } from "@/components/profile-menu";
import { ReplyList } from "@/components/reply-list";
import { Composer } from "@/components/composer";
import { TopBar } from "@/components/top-bar";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import type { Adaptation, CapacityMode } from "@/harness/ability/types";
import { forgetSettings, setDwellMs, setScanMode, setScanMs } from "@/lib/settings";
import type { Reply } from "@/lib/types";
import { MemoryStore } from "@/lib/memory/store";
import { ReadFillScreen } from "@/components/read-fill/read-fill-screen";
import { Selectable } from "./selectable";
import { useState } from "react";
import { ScanProvider } from "./use-scanning";

const replies: Reply[] = [{ text: "Sure, love football.", noteIds: [], source: "model" }];

function withAbility(mode: CapacityMode, over: Partial<Adaptation>, ui: React.ReactNode) {
  const profile = DEFAULT_ABILITY;
  const value = { profile, mode, adaptation: { ...adaptation(mode, profile), ...over } };
  return render(
    <CapacityProvider value={value}>
      <ScanProvider>{ui}</ScanProvider>
    </CapacityProvider>,
  );
}
const switchUser = (ui: React.ReactNode) => withAbility("minimal", { scanning: true, confirmAmbiguous: false }, ui);
const key = (k: string) => fireEvent.keyDown(document.body, { key: k, code: k === " " ? "Space" : k });
const where = () => document.querySelector("[aria-label=\"Switch controls\"] [role=status]")?.textContent ?? "";
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
const walkTo = (text: string, press = " ") => {
  for (let i = 0; i < 40 && !where().includes(text); i++) key(press);
  expect(where()).toContain(text);
};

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

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
});
afterEach(() => {
  vi.useRealTimers();
  forgetSettings();
});

describe("an open menu is scanned (step)", () => {
  beforeEach(() => setScanMode("step"));
  const bar = (onRead = vi.fn()) => (
    <TopBar
      end={
        <>
          <MoreMenu
            actions={[
              { id: "read", label: "Read a letter or form", icon: <span />, onSelect: onRead },
              { id: "share", label: "Share on their phone", icon: <span />, onSelect: vi.fn() },
            ]}
          />
          <button type="button">Settings</button>
        </>
      }
    />
  );

  it("Menu opens, its items lead, Close menu is last, and a pick runs", async () => {
    const onRead = vi.fn();
    switchUser(bar(onRead));
    walkTo("Top bar");
    key("Enter");
    walkTo("More");
    key("Enter");
    await settle();
    expect(where()).toContain("Menu open");
    expect(where()).toContain("Read a letter or form");
    key(" ");
    expect(where()).toContain("Share on their phone");
    key(" ");
    expect(where()).toContain("Close menu");
    key(" ");
    expect(where()).toContain("Read a letter or form");
    key("Enter");
    expect(onRead).toHaveBeenCalledOnce();
    await settle();
    expect(where()).not.toContain("Menu open");
  });

  it("Close menu closes it and the scan goes back to the Menu button", async () => {
    switchUser(bar());
    walkTo("Top bar");
    key("Enter");
    walkTo("More");
    key("Enter");
    await settle();
    walkTo("Close menu");
    key("Enter");
    await settle();
    expect(screen.queryByRole("button", { name: "Read a letter or form" })).toBeNull();
    expect(where()).toBe("More");
  });

  it("Space on the Menu button that is lit and focused opens it, as Select does", async () => {
    switchUser(bar());
    walkTo("Top bar");
    key("Enter");
    walkTo("More");
    screen.getByRole("button", { name: "More" }).focus();
    key(" ");
    await settle();
    expect(screen.getByRole("button", { name: "Read a letter or form" })).toBeInTheDocument();
    expect(where()).toContain("Menu open");
  });

  it("the profile menu: its items are scanned, then Close menu", async () => {
    switchUser(<TopBar end={<ProfileMenu {...base} />} />);
    walkTo("Top bar");
    // A group with one choice is pressed straight away.
    key("Enter");
    await settle();
    expect(where()).toContain("Menu open");
    walkTo("Your notes");
    key("Enter");
    expect(base.onNotes).toHaveBeenCalled();
  });

  it("the phone profile menu: Settings by switch, and its Close menu is last", async () => {
    const onSettings = vi.fn();
    switchUser(<TopBar end={<ProfileMenu {...base} compact onSettings={onSettings} />} />);
    walkTo("Top bar");
    key("Enter");
    await settle();
    expect(where()).not.toContain("Close menu");
    walkTo("Settings");
    key("Enter");
    expect(onSettings).toHaveBeenCalled();
    // Open again: Close menu comes after the rows.
    await settle();
    walkTo("Top bar");
    key("Enter");
    await settle();
    key(" ");
    for (let i = 0; i < 40 && !where().includes("Close menu"); i++) key(" ");
    const lit = [...document.querySelectorAll('[data-scan="item"]')].at(0);
    expect(lit?.getAttribute("aria-label")).toBe("Close menu");
    key(" ");
    expect(where()).not.toContain("Close menu");
  });
});

describe("the phone menu hands back to the scan (step)", () => {
  beforeEach(() => setScanMode("step"));
  function Phone() {
    const [shown, setShown] = useState<string | null>(null);
    return (
      <>
        <TopBar
          end={
            <ProfileMenu
              {...base}
              compact
              extras={[{ id: "read", label: "Read a letter or form", icon: <span />, onSelect: () => setShown("Choose a file") }]}
              onSettings={() => setShown("Settings page")}
            />
          }
        />
        {shown && (
          <Selectable group="composer" order={0}>
            {shown}
          </Selectable>
        )}
      </>
    );
  }
  for (const [pick, target] of [["Read a letter or form", "Choose a file"], ["Settings", "Settings page"]] as const) {
    it(`after "${pick}" the next Space moves on and does not open the menu again`, async () => {
      switchUser(<Phone />);
      walkTo("Top bar");
      key("Enter");
      await settle();
      walkTo(pick);
      key("Enter");
      await settle();
      expect(document.querySelector("dialog[open]")).toBeNull();
      // The next Space moves the highlight; it never opens the menu again.
      // (The page's own control is a group of one, called "Type a reply" here.)
      for (let i = 0; i < 12 && where() !== "Type a reply"; i++) {
        key(" ");
        await settle();
        expect(document.querySelector("dialog[open]")).toBeNull();
      }
      expect(where()).toBe("Type a reply");
      key("Enter");
      expect(screen.getByRole("button", { name: target })).toBeInTheDocument();
      expect(document.querySelector("dialog[open]")).toBeNull();
    });
  }
});

describe("Read a letter or form by switch", () => {
  beforeEach(() => setScanMode("step"));
  it("Choose a file and Close are scanned on that screen", async () => {
    const memory = await MemoryStore.create();
    switchUser(<ReadFillScreen profileId="p1" memory={memory} readAloud={() => true} announce={vi.fn()} onClose={vi.fn()} />);
    await settle();
    // Enter the group and look at its choices.
    const labels: string[] = [];
    walkTo("Type a reply");
    key("Enter");
    for (let i = 0; i < 4; i++) {
      labels.push(where());
      key(" ");
    }
    expect(labels).toContain("Choose a file");
    expect(labels).toContain("Close");
  });
});

describe("an open menu is scanned (auto)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setScanMs(1000);
  });
  it("Select on Menu opens it and its first item is lit next", async () => {
    switchUser(
      <TopBar
        end={
          <>
            <MoreMenu actions={[{ id: "read", label: "Read a letter or form", icon: <span />, onSelect: vi.fn() }]} />
            <button type="button">Settings</button>
          </>
        }
      />,
    );
    key("x");
    key("x");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(where()).toContain("Menu open");
    expect(where()).toContain("Read a letter or form");
  });
});

describe("replies first", () => {
  beforeEach(() => setScanMode("step"));
  const card = { message: "I need help.", contacts: [] };
  it("cycle: Replies, Floor lines, Type a reply, top bar, Emergency", () => {
    switchUser(
      <>
        <TopBar end={<button type="button">Settings</button>} start={<EmergencyButton card={card} locale="en-CA" />} />
        <ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} />
        <FloorBar tone="polite" onSay={vi.fn()} />
        <Composer value="" onChange={vi.fn()} onSpeak={vi.fn()} onFocusReplies={vi.fn()} />
      </>,
    );
    const seen: string[] = [where()];
    for (let i = 0; i < 4; i++) {
      key(" ");
      seen.push(where());
    }
    expect(seen[0]).toBe("Replies");
    expect(seen[1]).toBe("Floor lines");
    expect(seen[2]).toBe("Type a reply");
    expect(seen[3]).toMatch(/^Top bar: /);
    expect(seen[4]).toBe("Emergency");
  });

  it("skips the empty replies region before replies arrive", () => {
    switchUser(
      <>
        <ReplyList replies={[]} speaking={null} status="idle" onSpeak={vi.fn()} onStop={vi.fn()} />
        <FloorBar tone="polite" onSay={vi.fn()} />
      </>,
    );
    expect(where()).toBe("Floor lines");
  });

  it("names the top bar group by what is in it", () => {
    switchUser(
      <TopBar
        end={
          <>
            <button type="button">Listen</button>
            <button type="button">New conversation</button>
          </>
        }
      />,
    );
    expect(where()).toBe("Top bar: Listen, New conversation");
  });
});

describe("Call 911 needs a separate confirm", () => {
  const spoken: string[] = [];
  const card = { message: "I need help.", contacts: [] };
  beforeEach(() => {
    spoken.length = 0;
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speaking: false, pending: false, getVoices: () => [], cancel: vi.fn(), speak: (u: { text: string; onstart?: () => void }) => {
      spoken.push(u.text);
      u.onstart?.();
    } });
  });
  afterEach(() => vi.unstubAllGlobals());

  const clicks: number[] = [];
  /** jsdom does not navigate: a click that nothing cancelled is a call. React hears it first, so this looks at the end of the bubble. */
  const onDocClick = (e: Event) => {
    if (e.target instanceof Element && e.target.closest('a[href^="tel:"]')) {
      if (!e.defaultPrevented) clicks.push(1);
      e.preventDefault();
    }
  };
  beforeEach(() => {
    clicks.length = 0;
    document.addEventListener("click", onDocClick);
  });
  afterEach(() => document.removeEventListener("click", onDocClick));
  const watch = () => screen.getByRole("link", { name: /Call 911|Press again/ });

  it("pointer: one tap asks for 4 s, a second tap calls, and anything else cancels", async () => {
    vi.useFakeTimers();
    render(<EmergencyButton card={card} locale="en-CA" />);
    fireEvent.click(screen.getByRole("button", { name: "Emergency" }));
    const a = watch();
    fireEvent.click(a);
    expect(clicks).toEqual([]);
    expect(screen.getByRole("link", { name: "Press again to call 911" })).toBeInTheDocument();
    fireEvent.click(a);
    expect(clicks).toEqual([1]);
    // Ask again, then let 4 s pass.
    fireEvent.click(a);
    expect(clicks).toEqual([1]);
    act(() => void vi.advanceTimersByTime(4100));
    expect(screen.getByRole("link", { name: "Call 911" })).toBeInTheDocument();
    fireEvent.click(a);
    expect(clicks).toEqual([1]);
  });

  it("step scan: the first select asks, the second calls", async () => {
    setScanMode("step");
    switchUser(<EmergencyButton card={card} locale="en-CA" />);
    key(" ");
    key("Enter");
    await settle();
    watch();
    walkTo("Call 911");
    key("Enter");
    expect(clicks).toEqual([]);
    expect(where()).toBe("Press again to call 911");
    key("Enter");
    expect(clicks).toEqual([1]);
  });

  it("step scan: moving on instead cancels", async () => {
    setScanMode("step");
    switchUser(<EmergencyButton card={card} locale="en-CA" />);
    key(" ");
    key("Enter");
    await settle();
    watch();
    walkTo("Call 911");
    key("Enter");
    key(" ");
    expect(where()).not.toBe("Press again to call 911");
    expect(clicks).toEqual([]);
  });

  it("auto scan: the highlight waits on it for the second press", async () => {
    setScanMode("auto");
    setScanMs(1000);
    vi.useFakeTimers();
    switchUser(<EmergencyButton card={card} locale="en-CA" />);
    // Open the card by two presses on Emergency (auto asks first).
    key("x");
    key("x");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    watch();
    // Walk the highlight to Call 911 without pressing.
    for (let i = 0; i < 12 && !where().includes("Call 911"); i++) act(() => void vi.advanceTimersByTime(1000));
    expect(where()).toContain("Call 911");
    key("x");
    expect(clicks).toEqual([]);
    expect(where()).toBe("Press again to call 911");
    act(() => void vi.advanceTimersByTime(2500));
    expect(where()).toBe("Press again to call 911");
    key("x");
    expect(clicks).toEqual([1]);
  });
});

describe("dwell does not confirm Call 911 by itself", () => {
  let calls = 0;
  beforeEach(() => {
    calls = 0;
    vi.useFakeTimers();
  });
  const dwelling = () =>
    withAbility(
      "minimal",
      { dwell: true, confirmAmbiguous: false },
      <Selectable group="cards" order={0} data-scan-confirm="Press again to call 911" onSelect={() => calls++}>
        Call 911
      </Selectable>,
    );
  const dwellOn = (el: Element, ms: number) => {
    fireEvent.pointerOver(el);
    act(() => void vi.advanceTimersByTime(ms));
  };

  it("staying on it never confirms", () => {
    setDwellMs(800);
    dwelling();
    const b = screen.getByRole("button", { name: "Call 911" });
    dwellOn(b, 800);
    expect(screen.getByRole("status")).toHaveTextContent("Dwell again to call 911");
    act(() => void vi.advanceTimersByTime(10000));
    expect(calls).toBe(0);
  });

  it("leaving and dwelling again does", () => {
    setDwellMs(800);
    dwelling();
    const b = screen.getByRole("button", { name: "Call 911" });
    dwellOn(b, 800);
    fireEvent.pointerOut(b);
    dwellOn(b, 800);
    expect(calls).toBe(1);
  });

  it("a long dwell time still has room to confirm", () => {
    setDwellMs(3000);
    dwelling();
    const b = screen.getByRole("button", { name: "Call 911" });
    dwellOn(b, 3000);
    fireEvent.pointerOut(b);
    dwellOn(b, 3000);
    expect(calls).toBe(1);
  });
});
