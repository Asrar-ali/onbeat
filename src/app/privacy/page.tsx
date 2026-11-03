import type { Metadata } from "next";
import { leavesDeviceItems, yourVoiceHint } from "@/components/privacy-copy";
import { CONTACT_PLACEHOLDER, inlineLink, P, Section, SitePage, Ul } from "@/components/site-page";

export const metadata: Metadata = {
  title: "Privacy – OnBeat",
  description: "What OnBeat keeps on your device, what leaves it, who receives it, and how to export or delete it.",
};

export default function PrivacyPage() {
  return (
    <SitePage title="Privacy">
      <P>This page says what OnBeat does with your words. It describes what the app does today. It does not say that OnBeat meets any particular law.</P>

      <Section title="What stays on this device">
        <P>
          OnBeat is local-first. Your profiles, notes, phrases, saved conversations and settings are kept in this browser, on this device. OnBeat has
          no accounts, and its servers keep no copy of your profile.
        </P>
      </Section>

      <Section title="What leaves this device" id="leaves-device">
        <P>These are all the ways words or sound leave your device. Each one happens only for the feature named.</P>
        <dl className="flex max-w-[60ch] flex-col gap-4 text-body">
          {leavesDeviceItems("server").map(([feature, sentence]) => (
            <div key={feature}>
              <dt className="font-bold">{feature}</dt>
              <dd>{sentence}</dd>
            </div>
          ))}
        </dl>
        <P>{yourVoiceHint("on-device-ai")}</P>
      </Section>

      <Section title="The AI services">
        <P>
          When a feature needs an AI service, OnBeat&apos;s server passes the words it needs to that service and returns the answer. The operator
          who runs this copy of OnBeat chooses which AI services it uses. They may include Groq, Cloudflare Workers AI, Anthropic, OpenAI, Google
          and Vercel AI Gateway. The operator can also use a model running on the operator&apos;s own computer, and can turn off every cloud service
          so that only that model is used. In that case your words go no further than that computer.
        </P>
        <P>
          Each AI service has its own rules for what it does with the words it receives. OnBeat does not log or store what it passes on. Your
          words are not used by OnBeat to train anything.
        </P>
        <P>
          Ask OnBeat, Read and fill, Scripts and Words use the same services. What you type or pick there, and the few notes that fit, are sent for
          that request. They only prepare things for you. You approve every action, and OnBeat itself sends nothing to anyone.
        </P>
      </Section>

      <Section title="The voice service">
        <P>
          If your voice is made by OnBeat&apos;s voice service, each line you speak goes through OnBeat&apos;s server to that service, which makes
          the audio. The operator runs it. It isn&apos;t stored or logged. If you choose a voice made on this device, nothing is sent for it.
        </P>
      </Section>

      <Section title="Partner view">
        <P>
          When you start sharing on the other person&apos;s phone, captions of what they say, the lines you speak and a typing signal are passed
          through OnBeat&apos;s server to their phone. They are kept in a room that only the link you share can open. They are deleted when you stop
          sharing, or after 2 hours at most. You must start sharing each time. Sharing stops while a conversation is off the record.
        </P>
      </Section>

      <Section title="Limits and the session cookie">
        <P>
          OnBeat sets one cookie, named onbeat_s. It is signed so the server knows a request comes from the OnBeat page, and it lasts 7 days. It
          holds a random number, not your name, your words or any profile. OnBeat uses it to apply limits on how much each visitor can use the AI
          and voice features each minute and each day. Without it those features do not work. If you turn cookies off, the rest of the app still
          works on your device.
        </P>
        <P>
          The server also sees your network address while it handles a request, to limit abuse. Counts of requests are kept only for as long as
          the limits need them. They contain no words.
        </P>
      </Section>

      <Section title="Analytics">
        <P>
          What you or the other person says is never sent to analytics. OnBeat does not use advertising or tracking scripts, and these pages load no
          third-party scripts. The timing stats in Settings are off until you turn them on and stay on this device.
        </P>
      </Section>

      <Section title="Feedback">
        <P>
          If you send feedback, only the message you write, the kind you pick and the OnBeat version are sent. Nothing from your conversations or
          notes is attached. Depending on how the operator set it up, your message goes to the operator&apos;s feedback inbox or opens in your own
          email app for you to send.
        </P>
      </Section>

      <Section title="Export and delete">
        <Ul>
          <li>Open the profile menu and choose Export this profile to save your notes, phrases and settings as a file. You can restore it on another device.</li>
          <li>Choose Delete this profile to remove its notes and phrases from this browser.</li>
          <li>Clearing this site&apos;s data in your browser removes everything OnBeat keeps on your device.</li>
          <li>Because OnBeat keeps no copy on its servers, there is nothing there to delete. Words passed to AI services are covered by their rules.</li>
        </Ul>
      </Section>

      <Section title="Children">
        <P>
          OnBeat is not designed for children under 13. Please do not make a profile for a child under 13 without talking to the operator first.
        </P>
      </Section>

      <Section title="Contact">
        <P>{CONTACT_PLACEHOLDER}</P>
        <P>
          You can also send feedback from the{" "}
          <a href="/about#feedback" className={inlineLink}>
            About page
          </a>
          .
        </P>
      </Section>
    </SitePage>
  );
}
