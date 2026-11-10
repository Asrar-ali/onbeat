import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmergencyButton } from "./emergency-card";

const card = { message: "I had a stroke. I can't speak. Please call 911.", contacts: [{ name: "Sam", phone: "+1 (555) 010-0100" }, { name: "Priya", phone: "555 0111" }] };

class Utterance {
  lang = "";
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public text: string) {}
}

let speak: ReturnType<typeof vi.fn>;
let cancel: ReturnType<typeof vi.fn>;
let fetchSpy: ReturnType<typeof vi.fn>;
let online: PropertyDescriptor | undefined;

beforeEach(() => {
  speak = vi.fn();
  cancel = vi.fn();
  fetchSpy = vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")));
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  vi.stubGlobal("speechSynthesis", { speak, cancel });
  online = Object.getOwnPropertyDescriptor(Navigator.prototype, "onLine");
  Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => false });
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (online) Object.defineProperty(Navigator.prototype, "onLine", online);
});

const spoken = () => speak.mock.calls.map(([u]) => (u as Utterance).text);

describe("EmergencyButton", () => {
  it("is a button named Emergency, big enough to hit", () => {
    render(<EmergencyButton card={card} locale="en-CA" />);
    const button = screen.getByRole("button", { name: "Emergency" });
    expect(button).toHaveClass("size-12");
  });

  it("speaks the stored message in the device voice with the network off, and sends nothing", async () => {
    expect(navigator.onLine).toBe(false);
    render(<EmergencyButton card={card} locale="en-CA" />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    expect(spoken()).toEqual([card.message]);
    expect((speak.mock.calls[0][0] as Utterance).lang).toBe("en-CA");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows the message big, with a call link for the locale's number and one for each contact", async () => {
    render(<EmergencyButton card={card} locale="en-GB" />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    const dialog = within(screen.getByRole("dialog", { name: "Emergency" }));
    expect(dialog.getByText(card.message)).toBeVisible();
    expect(dialog.getByRole("link", { name: "Call 999" })).toHaveAttribute("href", "tel:999");
    expect(dialog.getByRole("link", { name: "Call Sam" })).toHaveAttribute("href", "tel:+15550100100");
    expect(dialog.getByRole("link", { name: "Call Priya" })).toHaveAttribute("href", "tel:5550111");
    expect(dialog.getByText("+1 (555) 010-0100")).toBeVisible();
  });

  it("uses the number for each region, never a fixed one", async () => {
    for (const [locale, number] of [["en-CA", "911"], ["en-AU", "000"], ["de-DE", "112"], ["xx", "112"]]) {
      const { unmount } = render(<EmergencyButton card={{ ...card, contacts: [] }} locale={locale} />);
      await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
      expect(screen.getByRole("link", { name: `Call ${number}` })).toHaveAttribute("href", `tel:${number}`);
      unmount();
    }
  });

  it("says it again on request, and stops", async () => {
    render(<EmergencyButton card={card} locale="en-CA" />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    await userEvent.click(screen.getByRole("button", { name: "Say it again" }));
    expect(spoken()).toEqual([card.message, card.message]);
    cancel.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Stop speaking" }));
    expect(cancel).toHaveBeenCalled();
  });

  it("stops the app's own voice before it speaks", async () => {
    const order: string[] = [];
    speak.mockImplementation(() => order.push("device"));
    render(<EmergencyButton card={card} locale="en-CA" onBeforeSpeak={() => order.push("stop-app")} />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    expect(order).toEqual(["stop-app", "device"]);
  });

  it("still shows the message and the call links when this device cannot speak", async () => {
    vi.stubGlobal("speechSynthesis", undefined);
    render(<EmergencyButton card={card} locale="en-CA" />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    expect(screen.getByText(card.message)).toBeVisible();
    expect(screen.getByText("This device can't speak. Show this screen.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Call 911" })).toBeVisible();
  });

  it("stops speaking when the card is closed", async () => {
    render(<EmergencyButton card={card} locale="en-CA" />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    cancel.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(cancel).toHaveBeenCalled();
  });

  it("reads the device's locale when none is given", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-AU");
    render(<EmergencyButton card={{ ...card, contacts: [] }} />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    expect(screen.getByRole("link", { name: "Call 000" })).toBeVisible();
  });
});

describe("the open card", () => {
  it("has one way to close it, the word button", async () => {
    render(<EmergencyButton card={card} locale="en-CA" />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    expect(screen.getAllByRole("button", { name: /^Close/ })).toHaveLength(1);
  });

  it("fills 911 with the cue colour and its own text colour, and a contact with the raised fill and ink", async () => {
    render(<EmergencyButton card={card} locale="en-CA" />);
    await userEvent.click(screen.getByRole("button", { name: "Emergency" }));
    const call = screen.getByRole("link", { name: "Call 911" });
    expect(call).toHaveClass("bg-cue", "text-on-cue");
    expect(call).not.toHaveClass("bg-raised");
    const contact = screen.getByRole("link", { name: "Call Sam" });
    expect(contact).toHaveClass("bg-raised", "text-ink");
    expect(contact).not.toHaveClass("bg-cue");
  });
});

describe("EmergencyButton before the card is read", () => {
  it("is disabled, and says nothing, until the profile's card has loaded", async () => {
    const { rerender } = render(<EmergencyButton card={card} locale="en-CA" ready={false} />);
    const button = screen.getByRole("button", { name: "Emergency" });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(speak).not.toHaveBeenCalled();
    rerender(<EmergencyButton card={card} locale="en-CA" ready />);
    expect(screen.getByRole("button", { name: "Emergency" })).toBeEnabled();
  });
});
