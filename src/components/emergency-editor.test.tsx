import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_EMERGENCY_MESSAGE } from "@/harness/emergency/store";
import { EmergencyEditor } from "./emergency-editor";

const card = { message: "I had a stroke. Please call my sister.", contacts: [{ name: "Sam", phone: "555 0100" }] };

describe("EmergencyEditor", () => {
  it("shows the message and the contacts", () => {
    render(<EmergencyEditor card={card} onSave={vi.fn()} />);
    expect(screen.getByRole("textbox", { name: "Emergency message" })).toHaveValue(card.message);
    expect(screen.getByRole("textbox", { name: "Contact 1 name" })).toHaveValue("Sam");
    expect(screen.getByRole("textbox", { name: "Contact 1 phone" })).toHaveValue("555 0100");
    expect(screen.getByText(/spoken in your device's voice/)).toBeVisible();
    expect(screen.getByText(/stays on this device/)).toBeVisible();
  });

  it("saves an edited message and a new contact", async () => {
    const onSave = vi.fn();
    render(<EmergencyEditor card={card} onSave={onSave} />);
    const message = screen.getByRole("textbox", { name: "Emergency message" });
    await userEvent.clear(message);
    await userEvent.type(message, "Please call Sam.");
    await userEvent.click(screen.getByRole("button", { name: "Add a contact" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Contact 2 name" }), "Priya");
    await userEvent.type(screen.getByRole("textbox", { name: "Contact 2 phone" }), "+1 555 0111");
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(onSave).toHaveBeenCalledWith({
      message: "Please call Sam.",
      contacts: [
        { name: "Sam", phone: "555 0100" },
        { name: "Priya", phone: "+1 555 0111" },
      ],
    });
    expect(screen.getByRole("status")).toHaveTextContent("Saved.");
  });

  it("removes a contact", async () => {
    const onSave = vi.fn();
    render(<EmergencyEditor card={card} onSave={onSave} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove Sam" }));
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(onSave).toHaveBeenCalledWith({ message: card.message, contacts: [] });
  });

  it("goes back to the plain default message when it is emptied", async () => {
    const onSave = vi.fn();
    render(<EmergencyEditor card={card} onSave={onSave} />);
    await userEvent.clear(screen.getByRole("textbox", { name: "Emergency message" }));
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(onSave).toHaveBeenCalledWith({ message: DEFAULT_EMERGENCY_MESSAGE, contacts: card.contacts });
  });

  it("does not save a phone number that is not one, and says which", async () => {
    const onSave = vi.fn();
    render(<EmergencyEditor card={card} onSave={onSave} />);
    const phone = screen.getByRole("textbox", { name: "Contact 1 phone" });
    await userEvent.clear(phone);
    await userEvent.type(phone, "call me");
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Check the phone number for Sam.");
  });

  it("skips a contact row left empty, and stops at five", async () => {
    const onSave = vi.fn();
    render(<EmergencyEditor card={{ message: "Help.", contacts: [] }} onSave={onSave} />);
    await userEvent.click(screen.getByRole("button", { name: "Add a contact" }));
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(onSave).toHaveBeenCalledWith({ message: "Help.", contacts: [] });
    for (let i = 0; i < 5; i++) await userEvent.click(screen.getByRole("button", { name: "Add a contact" }));
    expect(screen.getByRole("button", { name: "Add a contact" })).toBeDisabled();
  });

  it("checks the message by saying it once, with no card and no call", async () => {
    const said: string[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speaking: false, pending: false, getVoices: () => [], cancel: vi.fn(), speak: (u: { text: string }) => said.push(u.text) });
    render(<EmergencyEditor card={card} onSave={vi.fn()} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Emergency message" }), " Thanks.");
    await userEvent.click(screen.getByRole("button", { name: "Check my emergency message" }));
    // Opening the check shows the text and says nothing.
    expect(said).toEqual([]);
    expect(screen.getByText("I had a stroke. Please call my sister. Thanks.", { selector: "#emergency-check" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Say it" }));
    expect(said).toEqual(["I had a stroke. Please call my sister. Thanks."]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("will not check an empty message, and Stop speaking scans first while it speaks", async () => {
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speaking: false, pending: false, getVoices: () => [], cancel: vi.fn(), speak: vi.fn() });
    render(<EmergencyEditor card={card} onSave={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Check my emergency message" }));
    await userEvent.click(screen.getByRole("button", { name: "Say it" }));
    expect(screen.getByRole("button", { name: "Stop speaking" })).toHaveAttribute("data-scan-order", "-1");
    await userEvent.clear(screen.getByRole("textbox", { name: "Emergency message" }));
    expect(screen.getByRole("button", { name: "Check my emergency message" })).toBeDisabled();
    vi.unstubAllGlobals();
  });

  it("says when there are edits that are not saved yet, and when they are", async () => {
    render(<EmergencyEditor card={card} onSave={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("");
    await userEvent.type(screen.getByRole("textbox", { name: "Emergency message" }), " Thanks.");
    expect(screen.getByRole("status")).toHaveTextContent("Not saved yet.");
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(screen.getByRole("status")).toHaveTextContent("Saved.");
  });

  it("puts a bad phone number next to its field, marks it invalid and moves the cursor there", async () => {
    render(<EmergencyEditor card={card} onSave={vi.fn()} />);
    const phone = screen.getByRole("textbox", { name: "Contact 1 phone" });
    await userEvent.clear(phone);
    await userEvent.type(phone, "abc");
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Check the phone number for Sam.");
    expect(phone).toHaveAttribute("aria-invalid", "true");
    expect(phone).toHaveAccessibleDescription("Check the phone number for Sam.");
    await vi.waitFor(() => expect(phone).toHaveFocus());
  });

  it("tells the person when an emptied message was replaced, and offers Undo after Remove", async () => {
    render(<EmergencyEditor card={card} onSave={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove Sam" }));
    expect(screen.queryByRole("textbox", { name: "Contact 1 name" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("textbox", { name: "Contact 1 name" })).toHaveValue("Sam");
    await userEvent.clear(screen.getByRole("textbox", { name: "Emergency message" }));
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(screen.getByRole("status")).toHaveTextContent("Saved. The empty message was replaced with the standard one.");
  });

  it("says why Add a contact is off at the limit", async () => {
    const five = { message: "Hi", contacts: Array.from({ length: 5 }, (_, i) => ({ name: "C" + i, phone: "555 010" + i })) };
    render(<EmergencyEditor card={five} onSave={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Add a contact" })).toBeDisabled();
    expect(screen.getByText("You can add up to 5.")).toBeVisible();
  });
});
