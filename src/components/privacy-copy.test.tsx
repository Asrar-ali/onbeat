import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HISTORY_TURNS } from "@/lib/suggest/request";
import { cloudCaptionsHint, cloudCaptionsLabel, cloudCaptionsShort, elevenVoicePickerHint, leavesDeviceItems, plainLeavesDeviceItems, REPLIES_HINT, SERVICE_FOR_ENV, settingsVoiceLine, voiceMaker, yourVoiceHint, yourVoiceSheetHint } from "./privacy-copy";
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

describe("problem reports and the services that handle data", () => {
  const rows = new Map(leavesDeviceItems("server"));

  it("has a Problem reports row: the page path, the app version and the scrubbed error, to the server log and Sentry if set", () => {
    const row = rows.get("Problem reports")!;
    expect(row).toMatch(/page path/);
    expect(row).toMatch(/version of the app/);
    expect(row).toMatch(/error/);
    expect(row).toMatch(/server log/);
    expect(row).toMatch(/Sentry/);
    expect(row).toMatch(/never what you wrote or said/);
  });

  it("names every service that handles data, in one row", () => {
    const row = rows.get("Services that handle your data")!;
    const withBackup = new Map(leavesDeviceItems("server", true, false, "elevenlabs", true)).get("Services that handle your data")!;
    for (const name of ["Vercel", "Upstash", "Modal", "Groq", "Cloudflare", "Deepgram", "ElevenLabs"]) expect(withBackup, name).toContain(name);
    const deepgramOnly = new Map(leavesDeviceItems("server", true, false, "deepgram")).get("Services that handle your data")!;
    expect(deepgramOnly).toContain("Clearer captions go to Deepgram, on Cloudflare.");
    expect(row).toMatch(/2 hours/);
    // Not "none is told who you are": the AI service gets the notes that fit and the name of the person you talk with.
    expect(row).toMatch(/only what the rows above list, and that can include names and notes you wrote/);
    expect(row).not.toMatch(/none is sent your profile|none is told who you are/i);
    // The voice service is Modal only when it is used.
    expect(row).toMatch(/If you use OnBeat's voice service, it runs on Modal/);
    expect(row).not.toMatch(/Your voice is made by Modal/);
  });

  it("names ElevenLabs in the voice row only when the person's voice is one of its voices", () => {
    expect(yourVoiceHint("server", true)).toMatch(/ElevenLabs/);
    expect(yourVoiceHint("server")).not.toMatch(/ElevenLabs/);
    expect(yourVoiceHint("device", true)).not.toMatch(/ElevenLabs/);
    expect(yourVoiceSheetHint("server", true)).toMatch(/ElevenLabs/);
    expect(yourVoiceSheetHint("server")).not.toMatch(/ElevenLabs/);
    const voice = (el: boolean) => leavesDeviceItems("server", true, el).find(([f]) => f === "Your voice")![1];
    expect(voice(true)).toMatch(/to ElevenLabs/);
    expect(voice(false)).not.toMatch(/ElevenLabs/);
  });

  it("has a named row for every provider environment variable the server code reads", () => {
    const row = rows.get("Services that handle your data")!;
    const code = ["src/harness/router/catalog.ts", "src/lib/server/providers.ts", "src/lib/server/elevenlabs.ts", "src/harness/partner/room.ts", "src/lib/monitoring/sentry.ts"]
      .map((file) => readFileSync(file, "utf8"))
      .join(" ");
    const configured = new Set([...code.matchAll(/\benv\.((?!LOCAL_)(?:[A-Z0-9]+_)+(?:API_KEY|TOKEN|ACCOUNT_ID|DSN|REST_URL|REST_TOKEN)(?![A-Z0-9_]))/g)].map((m) => m[1]));
    expect(code.length, "read").toBeGreaterThan(100); expect(configured.size).toBeGreaterThan(4);
    for (const name of configured) {
      const service = SERVICE_FOR_ENV[name];
      expect(service, `${name} has no named service`).toBeTruthy();
      expect(row, `${name} -> ${service}`).toContain(service);
    }
  });
});

describe("where a spoken line goes, in each state", () => {
  const row = (el: Parameters<typeof voiceMaker>[0] | "stand-in", engine: "server" | "device" = "server") => leavesDeviceItems(engine, true, el === true || el === false || el === "stand-in" ? el : false).find(([f]) => f === "Your voice")![1];

  it("Modal voice service: names the voice service, not ElevenLabs", () => {
    expect(yourVoiceHint("server", voiceMaker(false, false))).toBe("Each line you speak is sent through OnBeat's server to the voice service, which makes the audio. It isn't stored or logged.");
    expect(yourVoiceSheetHint("server", false)).toMatch(/^Your voice also goes through OnBeat's server\. /);
    expect(settingsVoiceLine("server", false, false)).toMatch(/our voice service/);
    expect(settingsVoiceLine("server", false, false)).not.toMatch(/ElevenLabs/);
  });

  it("stand-in ElevenLabs: says ElevenLabs speaks the OnBeat voice, in every place", () => {
    const maker = voiceMaker(false, true);
    expect(maker).toBe("stand-in");
    expect(yourVoiceHint("server", maker)).toMatch(/sent through OnBeat's server to ElevenLabs, which makes the audio in a stock voice like the OnBeat voice you picked/);
    expect(yourVoiceHint("server", maker)).toMatch(/If ElevenLabs can't speak, a voice on this device does/);
    expect(yourVoiceHint("server", maker)).not.toMatch(/through the voice service/);
    expect(yourVoiceSheetHint("server", maker)).toMatch(/to ElevenLabs, which speaks it in a stock voice/);
    expect(settingsVoiceLine("server", false, maker)).toMatch(/to ElevenLabs, a voice service, to be spoken in a voice like this one/);
    expect(row("stand-in")).toBe(yourVoiceHint("server", "stand-in"));
    expect(elevenVoicePickerHint(true, false)).toMatch(/whichever you pick here, the OnBeat voice too/);
    expect(elevenVoicePickerHint(false, true)).toMatch(/real person only with their permission/);
    // Settings keeps to plain words.
    const plain = plainLeavesDeviceItems("server", true, maker).find(([f]) => f === "Your voice")![1];
    expect(plain).toMatch(/to a voice service, which makes the audio in a voice like the one you picked/);
    expect(plain).not.toMatch(/ElevenLabs/);
  });

  it("a picked ElevenLabs voice with no voice service falls back to the device, not to a service that is not there", () => {
    expect(voiceMaker(true, true)).toBe("picked-no-service");
    expect(yourVoiceHint("server", "picked-no-service")).toMatch(/If ElevenLabs can't speak, a voice on this device does\.$/);
    expect(yourVoiceHint("server", true)).toMatch(/your OnBeat voice does, through the voice service/);
    expect(plainLeavesDeviceItems("server", true, "picked-no-service").find(([f]) => f === "Your voice")![1]).toMatch(/If it can't speak, a voice on this device does\./);
  });

  it("device only: nothing is sent, and ElevenLabs is not named even if the server has the stand-in", () => {
    for (const el of [false, true, "stand-in"] as const) {
      expect(row(el, "device")).toBe("Each line you speak is made by this device's built-in voice. Nothing is sent.");
      expect(yourVoiceSheetHint("device", el)).toMatch(/so nothing is sent for it/);
      expect(yourVoiceHint("on-device-ai", el)).toMatch(/Nothing is sent/);
    }
    expect(settingsVoiceLine("device", false, "stand-in")).toMatch(/spoken on this device/);
    expect(settingsVoiceLine("server", true, "stand-in")).toMatch(/Nothing is sent/);
  });

  it("the privacy page's list of services says when ElevenLabs makes OnBeat's voices", () => {
    const services = leavesDeviceItems("server").find(([f]) => f === "Services that handle your data")![1];
    expect(services).toMatch(/turned on the stand-in, ElevenLabs makes OnBeat's voices too/);
  });

  it("the sheet before the first Listen says it for the state it is given", () => {
    const { unmount } = render(<PrivacySheet open cloudCaptions={false} learning={false} voiceEngine="server" elevenlabs="stand-in" onConfirm={() => {}} onClose={() => {}} />);
    expect(screen.getByText(yourVoiceSheetHint("server", "stand-in"))).toBeInTheDocument();
    unmount();
    render(<PrivacySheet open cloudCaptions={false} learning={false} voiceEngine="server" onConfirm={() => {}} onClose={() => {}} />);
    expect(screen.getByText(yourVoiceSheetHint("server", false))).toBeInTheDocument();
  });
});

describe("the Settings copy of What leaves this device", () => {
  it("has the same rows as the privacy page and names no company", () => {
    for (const [voice, el, cap] of [["server", false, null], ["server", true, "elevenlabs"], ["server", "stand-in", "deepgram"], ["server", "picked-no-service", null], ["device", false, "elevenlabs"]] as const) {
      const plain = plainLeavesDeviceItems(voice, true, el, cap);
      expect(plain.map(([f]) => f)).toEqual(leavesDeviceItems(voice, true, el, cap).map(([f]) => f));
      for (const [feature, sentence] of plain) expect(sentence, feature).not.toMatch(/Deepgram|Cloudflare|ElevenLabs|Sentry|Groq|Anthropic|OpenAI|Google|Vercel|Upstash|Modal/);
    }
  });
});

describe("the Clearer captions copy names the service in use", () => {
  it("says ElevenLabs without claiming it is not stored or logged", () => {
    const long = cloudCaptionsHint("elevenlabs");
    expect(long).toContain("to ElevenLabs, a caption service");
    expect(long).toContain("OnBeat doesn't store it; ElevenLabs handles it under its own terms.");
    expect(long).not.toMatch(/stored or logged|Deepgram|Cloudflare/);
    expect(cloudCaptionsShort("elevenlabs")).toBe("Sends the sound of what they say to ElevenLabs, a caption service, for more accurate captions. OnBeat doesn't store it.");
    expect(cloudCaptionsLabel("elevenlabs")).toBe("Captions use ElevenLabs");
  });

  it("keeps the Deepgram wording as it was", () => {
    expect(cloudCaptionsHint("deepgram")).toContain("to Deepgram, on Cloudflare, and the caption from this device is corrected with its more accurate one. It isn't stored or logged.");
    expect(cloudCaptionsShort("deepgram")).toContain("to Deepgram, a caption service");
    expect(cloudCaptionsLabel("deepgram")).toBe("Captions use Deepgram");
  });

  it("is neutral when the service is not known", () => {
    for (const text of [cloudCaptionsHint(null), cloudCaptionsShort(null), cloudCaptionsLabel(null), cloudCaptionsHint(), cloudCaptionsLabel()]) expect(text).not.toMatch(/Deepgram|ElevenLabs|Cloudflare/);
    expect(cloudCaptionsLabel(null)).toBe("Captions use a caption service");
  });

  it("the Clearer captions row follows the service, and Settings' plain copy names none", () => {
    const row = (cap: "elevenlabs" | "deepgram" | null) => new Map(leavesDeviceItems("server", true, false, cap)).get("Clearer captions")!;
    expect(row("elevenlabs")).toContain("to ElevenLabs, a caption service. OnBeat doesn't store it; ElevenLabs handles it");
    expect(row("deepgram")).toContain("to Deepgram, on Cloudflare. It isn't stored or logged.");
    expect(row(null)).toContain("to a caption service.");
    for (const cap of ["elevenlabs", "deepgram", null] as const) {
      const plain = new Map(plainLeavesDeviceItems("server", true, false, cap)).get("Clearer captions")!;
      expect(plain).toContain("to a caption service");
      expect(plain).not.toMatch(/Deepgram|ElevenLabs|Cloudflare/);
    }
  });

  it("the services paragraph mentions Deepgram as backup only when it is set up", () => {
    const text = (cap: "elevenlabs" | "deepgram" | null, backup: boolean) => new Map(leavesDeviceItems("server", true, false, cap, backup)).get("Services that handle your data")!;
    expect(text("elevenlabs", true)).toContain("Clearer captions go to ElevenLabs, and to Deepgram, on Cloudflare, only if ElevenLabs can't answer.");
    expect(text("elevenlabs", false)).toContain("Clearer captions go to ElevenLabs.");
    expect(text("elevenlabs", false)).not.toMatch(/Deepgram/);
    expect(text(null, false)).toContain("a caption service");
  });
});
