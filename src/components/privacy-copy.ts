import { HISTORY_TURNS } from "@/lib/suggest/request";
import type { EngineChoice } from "@/lib/voice/choices";

/**
 * What the two optional features send and where, in the words used both in Settings and in the sheet
 * that appears the first time Listen is pressed. From the README's "How it will work".
 */
/** The caption service the server uses for Clearer captions; null when unknown (not asked yet, or not confirmed). */
export type CaptionServiceName = "elevenlabs" | "deepgram" | null;

/** Where a finished line goes and what happens to it there, by service. Unknown says only what is certain. */
const CAPTION_DESTINATION: Record<"elevenlabs" | "deepgram" | "none", { to: string; kept: string }> = {
  elevenlabs: { to: "ElevenLabs, a caption service", kept: "OnBeat doesn't store it; ElevenLabs handles it under its own terms." },
  deepgram: { to: "Deepgram, on Cloudflare", kept: "It isn't stored or logged." },
  none: { to: "a caption service", kept: "OnBeat doesn't store it; the service handles it under its own terms." },
};
const captionDest = (service: CaptionServiceName) => CAPTION_DESTINATION[service ?? "none"];

export function cloudCaptionsHint(service: CaptionServiceName = null): string {
  const d = captionDest(service);
  return `When the other person finishes speaking, the audio of that line is sent through OnBeat's server to ${d.to}, and the caption from this device is corrected with its more accurate one. ${d.kept} If the service is busy, the caption from this device stays.`;
}

/** The words shown and read out while listening with Clearer captions on. */
export function cloudCaptionsLabel(service: CaptionServiceName = null): string {
  return `Captions use ${service === "elevenlabs" ? "ElevenLabs" : service === "deepgram" ? "Deepgram" : "a caption service"}`;
}

export const LEARNING_HINT =
  "After a pause, OnBeat sends recent lines from your conversations, and the notes they relate to, to its AI service to spot new facts. When a conversation ends, it can also suggest one note of what you said, made on this device. Nothing is saved until you choose Keep.";

/** The same two choices in one short sentence each, for the first-Listen sheet. The full sentences above sit under "More detail". */
export function cloudCaptionsShort(service: CaptionServiceName = null): string {
  if (service === "elevenlabs") return "Sends the sound of what they say to ElevenLabs, a caption service, for more accurate captions. OnBeat doesn't store it.";
  if (service === "deepgram") return "Sends the sound of what they say to Deepgram, a caption service, for more accurate captions. It is not stored.";
  return "Sends the sound of what they say to a caption service, for more accurate captions. OnBeat doesn't store it.";
}
export const LEARNING_SHORT = "Sends recent lines of your talk to an AI service, to suggest notes. Nothing is saved until you press Keep.";
/** Replies are always asked for, so this is not a choice; the sheet says it in one line. */
export const REPLIES_SHORT = "To suggest replies, OnBeat sends what they said, your recent chat and a few matching notes to an AI service.";

/**
 * What each request for replies sends, for Settings and the first-Listen sheet. The README's "How it
 * will work" says the same; the number of turns comes from the code that sends them.
 */
export const REPLIES_HINT = `Each time replies are asked for, OnBeat's server passes to its AI service what the other person just said, the last ${HISTORY_TURNS} turns of the conversation (both of you), what you have typed, a line about the situation (the day and time of day, the place, and the name of the person you are talking with, when you have set them), the few notes that match, and a few of your saved phrases as style examples. It asks while the other person talks and while you type, and the AI service drafts three replies.`;

/**
 * Who makes the audio when the voice is made by a server. false: OnBeat's voice service. true: the voice the person picked
 * from ElevenLabs. "stand-in": the operator has no voice service, so a stock ElevenLabs voice speaks the OnBeat voice.
 * The copy says each plainly; nothing here is a claim the server did not confirm.
 */
export type ServerVoiceMaker = boolean | "stand-in" | "picked-no-service";

/** The maker for a profile: its picked ElevenLabs voice, or the stand-in when the server says it speaks OnBeat voices; a picked voice with no voice service has nothing but the device to fall back to. */
export function voiceMaker(picked: boolean, standIn: boolean): ServerVoiceMaker {
  if (picked) return standIn ? "picked-no-service" : true;
  return standIn ? "stand-in" : false;
}

/** What happens to each spoken line, by where the person's voice is made (Settings, "What leaves this device"). */
export function yourVoiceHint(engine: EngineChoice = "server", elevenlabs: ServerVoiceMaker = false): string {
  switch (engine) {
    case "device":
      return "Each line you speak is made by this device's built-in voice. Nothing is sent.";
    case "on-device-ai":
      return "Each line you speak is made on this device by a voice downloaded once. Nothing is sent.";
    default:
      if (elevenlabs === "stand-in")
        return "Each line you speak is sent through OnBeat's server to ElevenLabs, which makes the audio in a stock voice like the OnBeat voice you picked. OnBeat doesn't store or log it. ElevenLabs handles it under its own terms and the operator's account. If ElevenLabs can't speak, a voice on this device does.";
      return elevenlabs
        ? `Each line you speak is sent through OnBeat's server to ElevenLabs, which makes the audio in the voice you picked. OnBeat doesn't store or log it. ElevenLabs handles it under its own terms and the operator's account. If ElevenLabs can't speak, ${elevenlabs === "picked-no-service" ? "a voice on this device does." : "your OnBeat voice does, through the voice service."}`
        : "Each line you speak is sent through OnBeat's server to the voice service, which makes the audio. It isn't stored or logged.";
  }
}

/** The same in one sentence for the first-Listen sheet. */
export function yourVoiceSheetHint(engine: EngineChoice = "server", elevenlabs: ServerVoiceMaker = false): string {
  const list = "The full list is in Settings, under What leaves this device.";
  switch (engine) {
    case "device":
      return `Your voice is made by this device, so nothing is sent for it. ${list}`;
    case "on-device-ai":
      return `Your voice is made on this device, so nothing is sent for it. ${list}`;
    default:
      if (elevenlabs === "stand-in") return `Your voice also goes through OnBeat's server to ElevenLabs, which speaks it in a stock voice. ${list}`;
      return elevenlabs ? `Your voice also goes through OnBeat's server to ElevenLabs. ${list}` : `Your voice also goes through OnBeat's server. ${list}`;
  }
}

/** Settings, Voice: the one line under the current voice, by where it is made. */
export function settingsVoiceLine(engine: EngineChoice, basic: boolean, elevenlabs: ServerVoiceMaker = false): string {
  if (engine !== "server") return "Lines you say are spoken on this device. They aren't sent to our voice service.";
  if (basic) return "OnBeat's voice is not available, so your device speaks. Nothing is sent.";
  if (elevenlabs === "stand-in") return "Lines you say are sent through OnBeat to ElevenLabs, a voice service, to be spoken in a voice like this one. OnBeat doesn't store them.";
  return elevenlabs
    ? `Lines you say are sent through OnBeat to ElevenLabs, a voice service, to be spoken. OnBeat doesn't store them.${elevenlabs === "picked-no-service" ? " If it can't speak, a voice on this device does." : ""}`
    : "Lines you say are sent through OnBeat to our voice service to be spoken. They aren't stored.";
}

/** Settings, Voice, under the list of ElevenLabs voices. */
export function elevenVoicePickerHint(standIn: boolean, anyCloned: boolean): string {
  const where = standIn
    ? "Lines you say are sent through OnBeat to ElevenLabs to be spoken, whichever you pick here, the OnBeat voice too. If ElevenLabs can't speak, a voice on this device does."
    : "Lines you say are sent through OnBeat to ElevenLabs to be spoken. If it can't speak, your OnBeat voice does.";
  return anyCloned ? `${where} Use a voice made from a real person only with their permission.` : where;
}

/** Off the record: for this page only. What the switch does, and the line shown and announced while it is on. */
export const OFF_THE_RECORD_HINT =
  "Nothing from this conversation is queued for suggested notes, and Clearer captions stay off. It ends when you close or reload this page.";
export const OFF_THE_RECORD_ON = "Off the record. No notes are suggested and captions stay on this device.";

/**
 * What Ask OnBeat sends, in the words used in Settings and on the privacy page. The agent's request
 * (src/harness/agent/request.ts) carries these and nothing else.
 */
export const ASK_ONBEAT_HINT =
  "Only when you use Ask OnBeat. With each turn, OnBeat's server passes to its AI service the conversation so far (what you typed, and any letter, form or lines from the other person that it read for you), what its tools found, the few notes that fit, a short summary of how you use OnBeat, and the situation pack you picked. In a health pack, a second AI check may read a draft before it is shown. Anything that saves something or leaves OnBeat waits for your approval, and OnBeat sends nothing on your behalf: a text, email, call or calendar entry opens in your own app and you press send.";

import { STUDY_FILE_STAYS, STUDY_STILL_SENT } from "@/harness/research/study-copy";

export { STUDY_FILE_STAYS, STUDY_STILL_SENT };

/** What the partner view relays and keeps (src/harness/partner). */
export const PARTNER_VIEW_HINT =
  "Only when you start sharing, each time. Captions of what they say, the lines you speak and whether you are typing are passed through OnBeat's server to their phone, which opens a link with a private key. The link also holds your profile name, so their page can say who is sharing; the name stays in the link and is not sent to the server. A line they type comes back the same way. It is kept in the server's memory, or in the operator's Upstash Redis store when one is set up. It is deleted when you stop sharing, or after 2 hours at most. A short \"ended\" marker with no words is kept for up to 10 minutes. Sharing pauses while a conversation is off the record.";

/** The service each provider setting turns on, as the privacy page names it. A setting the server reads with no name here fails the test. */
export const SERVICE_FOR_ENV: Record<string, string> = {
  GROQ_API_KEY: "Groq",
  CLOUDFLARE_ACCOUNT_ID: "Cloudflare",
  CLOUDFLARE_API_TOKEN: "Cloudflare",
  MODAL_SPEAK_URL: "Modal",
  MODAL_TOKEN_ID: "Modal",
  MODAL_TOKEN_SECRET: "Modal",
  ANTHROPIC_API_KEY: "Anthropic",
  OPENAI_API_KEY: "OpenAI",
  GOOGLE_GENERATIVE_AI_API_KEY: "Google",
  AI_GATEWAY_API_KEY: "Vercel AI Gateway",
  UPSTASH_REDIS_REST_URL: "Upstash",
  UPSTASH_REDIS_REST_TOKEN: "Upstash",
  SENTRY_DSN: "Sentry",
  ELEVENLABS_API_KEY: "ElevenLabs",
};

/** `backup`: Cloudflare is set up too, so Deepgram answers when ElevenLabs can't. */
const servicesSentence = (captions: CaptionServiceName, backup: boolean): string =>
  `OnBeat is hosted on Vercel, which sees the addresses people connect from and keeps server logs. The AI service that drafts replies and explains letters is Groq or Cloudflare, or, if the operator set one up, Anthropic, OpenAI, Google or Vercel AI Gateway (through the operator's own account). ${captionsServices(captions, backup)} In Partner view, captions wait in the operator's Upstash Redis store for 2 hours at most. Problem reports can go to Sentry. Each of them is sent only what the rows above list, and that can include names and notes you wrote. If you use OnBeat's voice service, it runs on Modal. If the operator set up ElevenLabs and you pick one of its voices, that voice is made by ElevenLabs. If the operator has no voice service of their own and turned on the stand-in, ElevenLabs makes OnBeat's voices too, in a stock voice like the one you picked, and Settings says so.`;

function captionsServices(captions: CaptionServiceName, backup: boolean): string {
  if (captions === "elevenlabs") return `Clearer captions go to ElevenLabs${backup ? ", and to Deepgram, on Cloudflare, only if ElevenLabs can't answer" : ""}.`;
  if (captions === "deepgram") return "Clearer captions go to Deepgram, on Cloudflare.";
  return "Clearer captions go to a caption service, if the operator set one up.";
}

/**
 * Every way words or sound leave the device, in plain sentences: the rows of "What leaves this device" in
 * Settings and on the privacy page, which read it from here. From the README's "How it will work" and the
 * Suggested notes and Clearer captions paragraphs; if one of those changes, this does too. A feature that
 * sends something new adds its row here.
 */
export const leavesDeviceItems = (
  voice: EngineChoice = "server",
  studyJoinable = true,
  elevenlabs: ServerVoiceMaker = false,
  captions: CaptionServiceName = null,
  captionBackup = false,
): [feature: string, sentence: string][] =>
  allLeavesDeviceItems(voice, elevenlabs, captions, captionBackup).filter(([feature]) => studyJoinable || feature !== "Research study");

/** `studyJoinable` false leaves out the Research study row: no study can be joined, so there is nothing to describe. */
const allLeavesDeviceItems = (voice: EngineChoice, elevenlabs: ServerVoiceMaker, captions: CaptionServiceName, captionBackup: boolean): [feature: string, sentence: string][] => [
  ["Captions", "They are made on this device from the microphone. The sound stays here unless Clearer captions is on."],
  [
    "Clearer captions",
    `Off until you turn it on, and off while a conversation is off the record. When the other person finishes speaking, the audio of that line goes through OnBeat's server to ${captionDest(captions).to}. ${captionDest(captions).kept}`,
  ],
  ["Replies", REPLIES_HINT],
  ["Your voice", yourVoiceHint(voice, elevenlabs)],
  [
    "Words",
    "Only when you use Words. The one to four words you pick or type, the last thing the other person said, a few notes, the situation pack and how short to keep the sentences go through OnBeat's server to the AI service, which writes up to three sentences. You choose which one to say.",
  ],
  ["Ask OnBeat", ASK_ONBEAT_HINT],
  ["Partner view", PARTNER_VIEW_HINT],
  [
    "Suggested notes",
    "Off until you turn it on, and off while a conversation is off the record. After a pause, recent lines (what they said and what you typed) and the few notes they relate to are sent to the AI service. Nothing is saved until you choose Keep.",
  ],
  [
    "Conversation notes",
    "When Suggested notes is on, OnBeat can suggest one note of what you said when a conversation ends. It is made on this device, and nothing is sent for it. None is suggested while a conversation is off the record. Nothing is saved until you choose Keep.",
  ],
  ["Notes from a document", "Only when you import one: its text is sent to the AI service, which suggests short notes."],
  [
    "Letters and forms",
    "Only when you choose one to read. A typed file is read by OnBeat's server. A photo, or a scan with no typed words, is read by an AI service that can see images. The words, and the few notes that fit, go to the AI service, which explains it and suggests answers. Nothing is submitted anywhere or sent to whoever wrote it, and the printed copy is yours to hand over.",
  ],
  [
    "Scripts",
    "Scripts you write are stored on this device, in your profile. A line you say from one is sent the way any line you speak is: to the voice service unless you chose a voice made on this device, and to the other person's phone while you are sharing. If you ask Ask OnBeat to help write one, what you tell it goes the way Ask OnBeat's words go.",
  ],
  [
    "Research study",
    `Only if you join one. ${STUDY_FILE_STAYS} OnBeat sends the file nowhere. ${STUDY_STILL_SENT} The file has the study code, when you joined, your ability settings (typing, hands, speech, hearing, vision, reading and how you press things), the times and counts of what you did, when the screen changed how much it asks of you, and a record of each thing you said: when, and whether you typed or picked it. It never has any words in it. You choose if you share it, and with whom.`,
  ],
  [
    "Feedback",
    "Only if you send it. The message you write, the kind you pick and the OnBeat version go to the operator by a webhook, or open in your own email app for you to send. Nothing from your conversations or notes is attached.",
  ],
  [
    "Problem reports",
    "When something breaks on this device, OnBeat sends a short report: the page path, the version of the app, and the error with anything that looks like words, numbers or names taken out. It goes to the server log and, if the operator set it up, to Sentry. It is never what you wrote or said.",
  ],
  [
    "Timing stats",
    "Off until you turn it on. Only times and counts are kept, never what anyone said. They stay on this device. You can delete them in Settings.",
  ],
  ["Services that handle your data", servicesSentence(captions, captionBackup)],
  ["Everything else", "Your profiles, notes, phrases and settings stay in this browser."],
  ["Analytics", "What you or the other person says is never sent to analytics."],
];

/** Service names, which the privacy page lists in full. Settings keeps to plain words. */
const VENDORS = /Deepgram|Cloudflare|ElevenLabs|Sentry|Groq|Anthropic|OpenAI|Google|Vercel|Upstash|Modal/;

/**
 * "What leaves this device" for Settings: the same rows and the same facts, in plain words with no company names
 * (the privacy page has the full list, names included). Each row is the privacy page's sentence with the names put as what they do.
 */
export const plainLeavesDeviceItems = (
  voice: EngineChoice = "server",
  studyJoinable = true,
  elevenlabs: ServerVoiceMaker = false,
  captions: CaptionServiceName = null,
): [feature: string, sentence: string][] =>
  leavesDeviceItems(voice, studyJoinable, elevenlabs, captions).map(([feature, sentence]) => {
    if (feature === "Services that handle your data") {
      return [feature, "OnBeat runs on a hosting service that sees the addresses people connect from. Other services draft replies, make captions clearer, make the voice and keep Partner view lines for 2 hours at most. Each is sent only what the rows above list, and that can include names and notes you wrote. The privacy page names each one."];
    }
    const plain = sentence
      .replace(/ to Deepgram, on Cloudflare/g, " to a caption service")
      .replace(/ to ElevenLabs, a caption service\. OnBeat doesn't store it; ElevenLabs handles it/, " to a caption service. OnBeat doesn't store it; the service handles it")
      .replace(/ to ElevenLabs, which makes the audio in the voice you picked\. OnBeat doesn't store or log it\. ElevenLabs handles it under its own terms and the operator's account\. If ElevenLabs can't speak, (?:your OnBeat voice does, through the voice service|a voice on this device does)\./, (_m, ..._r) => _m.includes("on this device") ? " to a voice service, which makes the audio in the voice you picked. OnBeat doesn't store or log it. That service handles it under its own terms. If it can't speak, a voice on this device does." : " to a voice service, which makes the audio in the voice you picked. OnBeat doesn't store or log it. That service handles it under its own terms. If it can't speak, your OnBeat voice does.")
      .replace(/ to ElevenLabs, which makes the audio in a stock voice like the OnBeat voice you picked\. OnBeat doesn't store or log it\. ElevenLabs handles it under its own terms and the operator's account\. If ElevenLabs can't speak, a voice on this device does\./, " to a voice service, which makes the audio in a voice like the one you picked. OnBeat doesn't store or log it. That service handles it under its own terms. If it can't speak, a voice on this device does.")
      .replace(/ and, if the operator set it up, to Sentry\./, " and, if the operator set it up, to an error-reporting service.");
    return [feature, VENDORS.test(plain) ? plain.replace(new RegExp(VENDORS.source, "g"), "a service") : plain];
  });

/** Shown on the Privacy page only when the deployment sets ACCESS_CODES (one code per person). */
export const PERSONAL_CODE_HINT = "If you were given your own access code, OnBeat counts how often your code is used, for limits. It never records what you say.";
