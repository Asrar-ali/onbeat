import type { EngineChoice } from "@/lib/voice/choices";
import { REPLIES_HINT, yourVoiceHint } from "./privacy-copy";

/**
 * Every way words or sound leave the device, in plain sentences. From the README's "How it will work"
 * and the Suggested notes and Clearer captions paragraphs; if one of those changes, this does too.
 */
const items = (voice: EngineChoice): [feature: string, sentence: string][] => [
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

/** `voice`: where the open profile's voice is made; the voice service unless it is the device or on-device AI voice. */
export function WhatLeavesDevice({ voice = "server" }: { voice?: EngineChoice }) {
  return (
    <section aria-labelledby="leaves-device-heading" className="flex flex-col gap-2">
      <h2 id="leaves-device-heading" className="text-label font-bold">
        What leaves this device
      </h2>
      <dl className="flex flex-col gap-3 text-label">
        {items(voice).map(([feature, sentence]) => (
          <div key={feature}>
            <dt className="font-bold">{feature}</dt>
            <dd>{sentence}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
