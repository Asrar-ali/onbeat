import type { Metadata } from "next";
import { contactLine, inlineLink, P, Section, SitePage, Ul } from "@/components/site-page";

export const metadata: Metadata = {
  title: "Terms – OnBeat",
  description: "Plain-language draft of the terms for using OnBeat during the free pilot.",
};

export default function TermsPage() {
  const contact = contactLine();
  return (
    <SitePage title="Terms of use" current="terms">
      <Section title="What these terms are">
        <P>
          This is a plain-language draft of the rules for using OnBeat. It will be replaced by a reviewed version. If you use OnBeat, you agree to
          what is written here.
        </P>
      </Section>

      <Section title="A free pilot">
        <P>
          OnBeat is a free pilot. It is an early version that is being tried out and improved. Features can change, stop working or be removed
          without notice. There may be daily limits on how much you can use the AI and voice features, to keep it free for everyone.
        </P>
      </Section>

      <Section title="No warranty">
        <P>
          OnBeat is offered as it is, with no warranty. We do not promise that it will work, be available, be accurate or suit what you need. The
          AI can be wrong. Read the{" "}
          <a href="/safety" className={inlineLink}>
            safety page
          </a>{" "}
          before you rely on OnBeat for anything that matters. To the extent the rules where you live allow, the operator is not responsible for
          loss or harm that comes from using OnBeat.
        </P>
      </Section>

      <Section title="Your words and your data">
        <P>
          What you write, say and save is yours. Your profiles, notes and settings stay in your browser. The{" "}
          <a href="/privacy" className={inlineLink}>
            privacy page
          </a>{" "}
          says what is sent elsewhere and when. You are responsible for what you choose to say, send or share with OnBeat.
        </P>
      </Section>

      <Section title="Acceptable use">
        <P>Please use OnBeat to communicate and to get things done for yourself or for someone who has asked you to help them. Do not:</P>
        <Ul>
          <li>use it to harass, threaten, deceive or harm anyone;</li>
          <li>use it to pretend to be someone else, or to speak for a person who has not agreed;</li>
          <li>try to break it, overload it, or get around its limits and protections;</li>
          <li>use it to make or share anything illegal;</li>
          <li>depend on it in an emergency or for medical decisions.</li>
        </Ul>
        <P>We may limit or stop access for anyone who does not follow these rules.</P>
      </Section>

      <Section title="Changes">
        <P>We may change these terms. The date at the top of the page shows when they last changed. Using OnBeat after a change means you accept it.</P>
      </Section>

      {contact && (
        <Section title="Contact">
          <P>{contact}</P>
        </Section>
      )}
    </SitePage>
  );
}
