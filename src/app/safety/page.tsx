import type { Metadata } from "next";
import { inlineLink, P, Section, SitePage, Ul } from "@/components/site-page";

export const metadata: Metadata = {
  title: "Safety – OnBeat",
  description: "OnBeat is not a medical device. What the AI can get wrong, what you approve, and what the emergency button does not do.",
};

export default function SafetyPage() {
  return (
    <SitePage title="Safety" current="safety">
      <Section title="OnBeat is not a medical device">
        <P>
          OnBeat helps you say things and get tasks done. It is not a medical device. It gives no diagnosis and no medical advice, and it does not
          replace a doctor, a therapist or any other professional.
        </P>
        <P>OnBeat records and shapes your own words. It does not decide what a symptom means or what you should do about it.</P>
      </Section>

      <Section title="The AI can be wrong">
        <P>
          Replies, sentences, summaries and suggested answers are written by AI. AI can be wrong. It can leave something out, change a detail or
          say something you did not mean.
        </P>
        <Ul>
          <li>Read what you are about to say or send. Change it, or choose another.</li>
          <li>Check names, numbers, dates and doses against your own notes or a person you trust.</li>
          <li>
            OnBeat holds back an answer about health that your notes do not back up, and asks you to check. It cannot catch everything, so keep
            checking.
          </li>
        </Ul>
      </Section>

      <Section title="You decide">
        <P>
          You approve every action that saves something or leaves OnBeat. OnBeat can look up your notes and write drafts by itself, but it shows
          you what it wants to do and waits for you before it speaks, saves or hands anything to another app.
        </P>
        <P>
          OnBeat sends nothing on your behalf. When something is meant for another person, such as a text, an email, a call or a calendar
          entry, OnBeat opens it in your own app. You press send there.
        </P>
      </Section>

      <Section title="The emergency button">
        <P>
          The emergency card shows a large message, speaks it out loud in your device voice, and offers a link to start a phone call. It does not
          call for you. You have to press the call link yourself, on a device that can make calls.
        </P>
        <P>
          It is not a replacement for 911, 999 or 112 or for any other emergency service. If you or someone near you is in danger, call your local
          emergency number directly, or ask someone to call.
        </P>
        <P>
          Text-to-911 in Canada only works if you have registered your phone with your wireless carrier first. OnBeat does not send texts to
          emergency services. Find out how to register:
        </P>
        <a href="https://textwith911.ca" className={`${inlineLink} self-start`} target="_blank" rel="noopener noreferrer">
          textwith911.ca
        </a>
        <P>OnBeat needs a screen, and sometimes a network. If your battery is flat or you have no signal, it may not work when you need it.</P>
      </Section>

      <Section title="Tell us about a problem">
        <P>
          If OnBeat said something wrong or did something you did not expect, please tell us. Use the feedback form on the{" "}
          <a href="/about#feedback" className={inlineLink}>
            About page
          </a>
          .
        </P>
      </Section>
    </SitePage>
  );
}
