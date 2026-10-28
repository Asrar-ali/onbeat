import { HISTORY_TURNS } from "@/lib/suggest/request";

/**
 * What the two optional features send and where, in the words used both in Settings and in the sheet
 * that appears the first time Listen is pressed. From the README's "How it will work".
 */
export const CLOUD_CAPTIONS_HINT =
  "When the other person finishes speaking, the audio of that line is sent through OnBeat's server to Deepgram, on Cloudflare, and the caption from this device is corrected with its more accurate one. It isn't stored or logged. If the service is busy, the caption from this device stays.";

export const LEARNING_HINT =
  "After a pause, OnBeat sends recent lines from your conversations, and the notes they relate to, to its AI service to spot new facts. Nothing is saved until you choose Keep.";

/**
 * What each request for replies sends, for Settings and the first-Listen sheet. The README's "How it
 * will work" says the same; the number of turns comes from the code that sends them.
 */
export const REPLIES_HINT = `Each time replies are asked for, OnBeat's server passes to its AI service what the other person just said, the last ${HISTORY_TURNS} turns of the conversation (both of you), what you have typed, a line about the situation (the day and time of day, the place, and the name of the person you are talking with, when you have set them), the few notes that match, and a few of your saved phrases as style examples. It asks while the other person talks and while you type, and the AI service drafts three replies.`;

/** Off the record: for this page only. What the switch does, and the line shown and announced while it is on. */
export const OFF_THE_RECORD_HINT =
  "Nothing from this conversation is queued for suggested notes, and Clearer captions stay off. It ends when you close or reload this page.";
export const OFF_THE_RECORD_ON = "Off the record. No notes are suggested and captions stay on this device.";
