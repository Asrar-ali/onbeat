import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HISTORY_TURNS } from "@/lib/suggest/request";
import { leavesDeviceItems, REPLIES_HINT, yourVoiceHint } from "./privacy-copy";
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

  it("has a row for every feature that sends words, sound or text out of the device, and says what each sends", () => {
    const rows = new Map(leavesDeviceItems("server"));
    for (const feature of ["Clearer captions", "Replies", "Your voice", "Words", "Ask OnBeat", "Partner view", "Suggested notes", "Notes from a document", "Letters and forms", "Scripts", "Research study", "Feedback", "Analytics"]) {
      expect(rows.has(feature), feature).toBe(true);
    }
    expect(rows.get("Ask OnBeat")).toMatch(/conversation so far.*what its tools found.*notes that fit.*summary of how you use OnBeat.*situation pack/);
    expect(rows.get("Ask OnBeat")).toMatch(/waits for your approval/);
    expect(rows.get("Ask OnBeat")).toMatch(/opens in your own app/);
    expect(rows.get("Partner view")).toMatch(/captions of what they say, the lines you speak and whether you are typing/i);
    expect(rows.get("Partner view")).toMatch(/line they type comes back/);
    expect(rows.get("Partner view")).toMatch(/deleted when you stop sharing, or after 2 hours at most/);
    expect(rows.get("Partner view")).toMatch(/10 minutes/);
    expect(rows.get("Partner view")).toMatch(/off the record/);
    expect(rows.get("Words")).toMatch(/last thing the other person said/);
    expect(rows.get("Letters and forms")).toMatch(/Nothing is submitted anywhere/);
    expect(rows.get("Scripts")).toMatch(/stored on this device/);
    expect(rows.get("Scripts")).toMatch(/line you say from one is sent the way any line you speak is: to the voice service unless you chose a voice made on this device, and to the other person's phone while you are sharing/);
    expect(rows.get("Scripts")).not.toMatch(/no network/);
    expect(rows.get("Conversation notes")).toMatch(/^When Suggested notes is on,/);
    expect(rows.get("Research study")).toMatch(/study code.*ability settings \(typing, hands, speech, hearing, vision, reading and how you press things\).*times and counts.*each thing you said: when, and whether you typed or picked it.*never has any words/);
    expect(rows.get("Research study")).toMatch(/You choose if you share it/);
    expect(rows.get("Research study")).toMatch(/stays on this device until you save it/);
    expect(rows.get("Feedback")).toMatch(/message you write, the kind you pick and the OnBeat version/);
  });

  it("keeps the voice row aware of where the voice is made, and nothing else changes with it", () => {
    const server = new Map(leavesDeviceItems("server"));
    const device = new Map(leavesDeviceItems("device"));
    expect(device.get("Your voice")).toBe(yourVoiceHint("device"));
    expect([...device.keys()]).toEqual([...server.keys()]);
    for (const [feature, sentence] of server) if (feature !== "Your voice") expect(device.get(feature)).toBe(sentence);
  });

  it("the sheet says the two choices send words or sound", () => {
    render(<PrivacySheet open cloudCaptions={false} learning={false} onConfirm={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/send words or sound to other services/)).toBeInTheDocument();
  });
});

describe("What leaves this device and the study", () => {
  it("leaves the Research study row out when no study can be joined, and keeps it when one can", () => {
    expect(leavesDeviceItems("server", false).map(([f]) => f)).not.toContain("Research study");
    expect(leavesDeviceItems("server", true).map(([f]) => f)).toContain("Research study");
    const { unmount } = render(<WhatLeavesDevice study={false} />);
    expect(screen.queryByText("Research study", { selector: "dt" })).not.toBeInTheDocument();
    unmount();
    render(<WhatLeavesDevice study />);
    expect(screen.getByText("Research study", { selector: "dt" })).toBeInTheDocument();
  });
});
