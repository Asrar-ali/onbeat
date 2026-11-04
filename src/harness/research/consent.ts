import { STUDY_FILE_STAYS, STUDY_STILL_SENT } from "@/components/privacy-copy";
import type { StudyConfig } from "./study-config";

/**
 * The consent text for a research study, in plain language: short sentences, one idea in each, so it can
 * be read by people with aphasia. Every line is one sentence. It is built from the study's config (the
 * researcher contact and the REB number): there is no text without it, so no placeholder can be shown.
 * Whenever a word here changes, change CONSENT_WORDING in study.ts: it is saved with the person's agreement.
 *
 * DRAFT until the Research Ethics Board approves the wording.
 */
export interface ConsentSection {
  id: string;
  heading: string;
  lines: string[];
}

/** Words that are hard to read for a person with aphasia, or that mean something other than what the app does. A test keeps them out. */
export const CONSENT_BANNED_WORDS = [/\blines?\b/i, /timing stats/i, /ability choices/i, /simpler or fuller/i, /\bon this device\. everything/i];

export function consentSections(config: StudyConfig): ConsentSection[] {
  return [
    {
      id: "what",
      heading: "What the study is",
      lines: [
        "This is a research study.",
        "A research team at Lakehead University runs it.",
        "The team wants to see how OnBeat helps.",
        "It is for people after a stroke or a spinal cord injury.",
        "You choose if you join.",
        "If you say no, nothing changes for you.",
      ],
    },
    {
      id: "collected",
      heading: "What is collected",
      lines: [
        "OnBeat keeps when things happen.",
        "It keeps how long things take.",
        "It counts how many replies you pick.",
        "It keeps when the screen gets more or fewer choices.",
        "It keeps the choices you made about how you use OnBeat.",
        "Each time you speak, OnBeat records that you did, and when.",
        "It also records how it was made, such as typed or picked.",
        "It does not record the words.",
        "Joining switches on the record of how long things take.",
        "Your study code is on all of it.",
      ],
    },
    {
      id: "never",
      heading: "What is never collected",
      lines: [
        "OnBeat never keeps what you say.",
        "It never keeps what you type.",
        "It never keeps what other people say.",
        "It never keeps your notes, your name or your voice.",
        "The record of what you said has no words in it.",
      ],
    },
    {
      id: "sharing",
      heading: "Who gets it",
      lines: [
        "OnBeat sends the study file nowhere.",
        STUDY_FILE_STAYS,
        STUDY_STILL_SENT,
        "You can see this in Settings, under What leaves this device.",
        "You choose if you share the file, and with whom.",
        "Someone you trust can help you.",
      ],
    },
    {
      id: "stop",
      heading: "How to stop",
      lines: [
        "You can stop at any time.",
        "You do not need a reason.",
        "Open Settings, then Research study, then Leave the study.",
        "OnBeat will ask if you want to delete what it kept.",
        "If you say yes, it is gone from this device.",
        "If you already shared a file, ask the team to remove it.",
      ],
    },
    {
      id: "contact",
      heading: "Who to contact",
      lines: [config.contact, "Ask them any question about the study."],
    },
    {
      id: "ethics",
      heading: "Ethics approval",
      lines: ["A group called the Research Ethics Board checks this study.", `Approval number: ${config.reb}`],
    },
  ];
}
