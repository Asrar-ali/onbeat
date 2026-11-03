/**
 * The consent text for a research study, in plain language: short sentences, one idea in each, so it can
 * be read by people with aphasia. Every line is one sentence. Whenever a word here changes, change
 * CONSENT_VERSION in study.ts: it is saved with the person's agreement.
 *
 * DRAFT. The researcher contact and the REB number are placeholders until the lab and its Research
 * Ethics Board supply them; nothing here is approved text.
 */
export interface ConsentSection {
  id: string;
  heading: string;
  lines: string[];
}

export const RESEARCHER_PLACEHOLDER = "[Researcher name and email]";
export const REB_PLACEHOLDER = "REB number: [to be added]";

export const CONSENT_SECTIONS: ConsentSection[] = [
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
      "It keeps when the screen becomes simpler or fuller.",
      "It keeps the ability choices you made in OnBeat.",
      "It keeps a list of lines you said and actions you approved.",
      "That list has the time of each one.",
      "It also says how each was made, such as typed or picked.",
      "Joining turns on your timing stats.",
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
      "The list of lines has no words in it.",
    ],
  },
  {
    id: "sharing",
    heading: "Who gets it",
    lines: [
      "OnBeat sends nothing by itself.",
      "Everything stays on this device.",
      "You can save a file of it.",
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
      "OnBeat will ask if you want to delete the stats it kept.",
      "If you say yes, they are gone from this device.",
      "If you already shared a file, ask the team to remove it.",
    ],
  },
  {
    id: "contact",
    heading: "Who to contact",
    lines: [RESEARCHER_PLACEHOLDER, "Ask them any question about the study."],
  },
  {
    id: "ethics",
    heading: "Ethics approval",
    lines: ["A Research Ethics Board reviews this study.", REB_PLACEHOLDER],
  },
];
