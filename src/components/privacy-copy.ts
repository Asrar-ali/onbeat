import { HISTORY_TURNS } from "@/lib/suggest/request";
import type { EngineChoice } from "@/lib/voice/choices";

/**
 * What the two optional features send and where, in the words used both in Settings and in the sheet
 * that appears the first time Listen is pressed. From the README's "How it will work".
 */
export const CLOUD_CAPTIONS_HINT =
  "When the other person finishes speaking, the audio of that line is sent through OnBeat's server to Deepgram, on Cloudflare, and the caption from this device is corrected with its more accurate one. It isn't stored or logged. If the service is busy, the caption from this device stays.";

export const LEARNING_HINT =
  "After a pause, OnBeat sends recent lines from your conversations, and the notes they relate to, to its AI service to spot new facts. When a conversation ends, it can also suggest one note of what you said, made on this device. Nothing is saved until you choose Keep.";

/**
 * What each request for replies sends, for Settings and the first-Listen sheet. The README's "How it
 * will work" says the same; the number of turns comes from the code that sends them.
 */
export const REPLIES_HINT = `Each time replies are asked for, OnBeat's server passes to its AI service what the other person just said, the last ${HISTORY_TURNS} turns of the conversation (both of you), what you have typed, a line about the situation (the day and time of day, the place, and the name of the person you are talking with, when you have set them), the few notes that match, and a few of your saved phrases as style examples. It asks while the other person talks and while you type, and the AI service drafts three replies.`;

/** What happens to each spoken line, by where the person's voice is made (Settings, "What leaves this device"). */
export function yourVoiceHint(engine: EngineChoice = "server"): string {
  switch (engine) {
    case "device":
      return "Each line you speak is made by this device's built-in voice. Nothing is sent.";
    case "on-device-ai":
      return "Each line you speak is made on this device by a voice downloaded once. Nothing is sent.";
    default:
      return "Each line you speak is sent through OnBeat's server to the voice service, which makes the audio. It isn't stored or logged.";
  }
}

/** The same in one sentence for the first-Listen sheet. */
export function yourVoiceSheetHint(engine: EngineChoice = "server"): string {
  const list = "The full list is in Settings, under What leaves this device.";
  switch (engine) {
    case "device":
      return `Your voice is made by this device, so nothing is sent for it. ${list}`;
    case "on-device-ai":
      return `Your voice is made on this device, so nothing is sent for it. ${list}`;
    default:
      return `Your voice also goes through OnBeat's server. ${list}`;
  }
}

/** Off the record: for this page only. What the switch does, and the line shown and announced while it is on. */
export const OFF_THE_RECORD_HINT =
  "Nothing from this conversation is queued for suggested notes, and Clearer captions stay off. It ends when you close or reload this page.";
export const OFF_THE_RECORD_ON = "Off the record. No notes are suggested and captions stay on this device.";

/**
 * Every way words or sound leave the device, in plain sentences: the rows of "What leaves this device" in
 * Settings and on the privacy page, which read it from here. From the README's "How it will work" and the
 * Suggested notes and Clearer captions paragraphs; if one of those changes, this does too.
 */
export const leavesDeviceItems = (voice: EngineChoice = "server"): [feature: string, sentence: string][] => [
  ["Captions", "They are made on this device from the microphone. The sound stays here unless Clearer captions is on."],
  [
    "Clearer captions",
    "Off until you turn it on, and off while a conversation is off the record. When the other person finishes speaking, the audio of that line goes through OnBeat's server to Deepgram, on Cloudflare. It isn't stored or logged.",
  ],
  ["Replies", REPLIES_HINT],
  ["Your voice", yourVoiceHint(voice)],
  [
    "Suggested notes",
    "Off until you turn it on, and off while a conversation is off the record. After a pause, recent lines (what they said and what you typed) and the few notes they relate to are sent to the AI service. Nothing is saved until you choose Keep.",
  ],
  ["Notes from a document", "Only when you import one: its text is sent to the AI service, which suggests short notes."],
  [
    "Letters and forms",
    "Only when you choose one to read: its words (or the photo) and the few notes that fit are sent to the AI service, which explains it and suggests answers. Nothing is sent to whoever wrote it, and the printed copy is yours to hand over.",
  ],
  [
    "Timing stats",
    "Off until you turn it on. Only times and counts are kept, never what anyone said. They stay on this device. You can delete them in Settings.",
  ],
  ["Everything else", "Your profiles, notes, phrases and settings stay in this browser."],
  ["Analytics", "What you or the other person says is never sent to analytics."],
];
