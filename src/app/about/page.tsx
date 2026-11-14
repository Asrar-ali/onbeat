import type { Metadata } from "next";
import Link from "next/link";
import { Feedback } from "@/components/feedback";
import { inlineLink, P, Section, SitePage } from "@/components/site-page";
import { primaryButton } from "@/components/ui";

export const metadata: Metadata = {
  title: "About – OnBeat",
  description: "OnBeat helps people whose disability changes how they talk, type or use a screen to say what they mean.",
};

const ABILITIES: [name: string, text: string][] = [
  ["Talk", "See what the other person says as captions. OnBeat suggests replies. You pick one or type your own, and your device speaks it."],
  ["Words", "Pick one to four words. OnBeat turns them into a few sentences. You choose which one to say."],
  ["Partner view", "Show the captions on the other person's phone with a QR code. They can type to you."],
  ["Ask OnBeat", "Ask for help with a task, by typing, with words or with your voice. It asks you before it saves or sends anything."],
  ["Read and fill", "Take a photo of a letter or a form. OnBeat explains it in plain words and suggests answers from your notes. You approve each answer, then print."],
  ["Scripts", "Write what you want to say ahead of time, when you feel well. Say it later one step at a time, with one tap."],
  ["Situation packs", "Words and a style for a place, such as a doctor's office, a pharmacy or a café."],
  ["Emergency card", "A large card with your message. It speaks the message and offers a link to call. It does not call for you."],
];

export default function AboutPage() {
  return (
    <SitePage title="About OnBeat" current="about">
      <P>
        OnBeat helps you say what you mean and get things done. It suggests words, and you decide what is said. The words you use are yours.
      </P>
      <Link href="/" className={`${primaryButton} inline-flex items-center self-start no-underline`}>
        Open OnBeat
      </Link>

      <Section title="Who it is for">
        <P>
          OnBeat is for people whose disability changes how they talk, type or use a screen. It was made first for people who have had a stroke or a
          spinal cord injury. It adapts to what is easy and what is hard for you: fewer and bigger choices, a switch, hovering instead of tapping,
          or only your voice.
        </P>
      </Section>

      <Section title="What it can do">
        <ul className="flex flex-col gap-4">
          {ABILITIES.map(([name, text]) => (
            <li key={name} className="flex flex-col gap-1">
              <h3 className="text-body font-bold">{name}</h3>
              <p className="max-w-[65ch] text-body">{text}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="How privacy works">
        <P>
          Your profile, notes and settings stay in this browser. Words only leave your device when a feature needs an AI service or a voice
          service, and only for that feature. What anyone says is never sent to analytics. You can export or delete your profile at any time.{" "}
          <a href="/privacy" className={inlineLink}>
            Read the full privacy page
          </a>
          .
        </P>
      </Section>

      <Section title="What it is not">
        <P>
          OnBeat is a free pilot. It is{" "}
          <a href="/safety" className={inlineLink}>
            not a medical device
          </a>
          . It gives no diagnosis and no medical advice, the AI can be wrong, and the emergency card does not call for you. Please read the{" "}
          <a href="/safety" className={inlineLink}>
            safety page
          </a>{" "}
          and the{" "}
          <a href="/terms" className={inlineLink}>
            terms
          </a>
          .
        </P>
      </Section>

      <Section title="Tell us what you think" id="feedback">
        <P>Something wrong? An idea? Tell us.</P>
        <Feedback />
      </Section>
    </SitePage>
  );
}
