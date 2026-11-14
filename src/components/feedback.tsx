"use client";

import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { useId, useRef, useState } from "react";
import { FEEDBACK_MESSAGE_MAX, type FeedbackCategory } from "@/lib/feedback/limits";
import { fetchWithSession } from "@/lib/session-client";
import { APP_VERSION } from "@/lib/version";
import { fieldLabel, hint, primaryButton, textArea } from "./ui";

const KINDS: [FeedbackCategory, string][] = [
  ["problem", "Something is wrong"],
  ["idea", "An idea"],
  ["other", "Something else"],
];

/** The server says which address to write to in a header; anything that isn't a plain address is ignored. */
const PLAIN_ADDRESS = /^[^\s@<>,;?&:]+@[^\s@<>,;?&:]+\.[^\s@<>,;?&:]+$/;

/**
 * A mailto: link has to stay short enough for email apps, and what counts is its length once encoded
 * (an accented letter takes 6 characters, most other scripts 9). A longer message is cut and the person is told to paste the rest.
 */
export const MAILTO_BODY_ENCODED_MAX = 1800;

/** The start of `text` whose encoded length is at most `max`, never cutting a character in two. */
export function fitForMail(text: string, max: number = MAILTO_BODY_ENCODED_MAX): { text: string; cut: boolean } {
  let used = 0;
  let out = "";
  for (const char of text) {
    let encoded: string;
    try {
      encoded = encodeURIComponent(char);
    } catch {
      // A lone half of a surrogate pair can't be encoded; it would break the link, so it is dropped.
      continue;
    }
    used += encoded.length;
    if (used > max) return { text: out, cut: true };
    out += char;
  }
  return { text: out, cut: false };
}

type Notice = { kind: "status" | "alert"; text: string } | null;

interface Props {
  /** For tests. */
  fetchImpl?: typeof fetch;
  /** Opens a mailto: link; for tests. */
  openMail?: (href: string) => void;
  appVersion?: string;
}

/**
 * A short form to tell the team something. It sends the message you type, the kind you pick and the
 * OnBeat version, and nothing else: it reads no conversation, note or profile. If the server passes it
 * on, you are thanked. If not, your own email app opens with the message ready, and you press send.
 */
export function Feedback({ fetchImpl, openMail = (href) => window.location.assign(href), appVersion = APP_VERSION }: Props) {
  const id = useId();
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState<FeedbackCategory>("problem");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  async function send() {
    const text = message.trim();
    if (sending) return;
    if (!text) {
      setNotice({ kind: "alert", text: "Write a message first." });
      box.current?.focus();
      return;
    }
    setSending(true);
    setNotice(null);
    try {
      const res = await fetchWithSession(
        "/api/feedback",
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: text, category, appVersion }) },
        fetchImpl,
      );
      if (res.status === 200) {
        setMessage("");
        setNotice({ kind: "status", text: "Thank you. Your feedback was sent." });
      } else if (res.status === 204) {
        const address = res.headers.get("x-feedback-email")?.trim();
        if (address && PLAIN_ADDRESS.test(address)) {
          const subject = `OnBeat feedback (${KINDS.find(([k]) => k === category)?.[1].toLowerCase()})`;
          const { text: body, cut: long } = fitForMail(text);
          openMail(`mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${body}\n\n--\nOnBeat ${appVersion}`)}`);
          setNotice({
            kind: "status",
            text: `Your email app should open. Press send there. OnBeat has sent nothing.${long ? " The email has only the first part. Paste the rest in." : ""}`,
          });
        } else {
          setNotice({ kind: "alert", text: "No feedback address is set up yet. Your message is still here." });
        }
      } else if (res.status === 429) {
        const reason = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
        setNotice({
          kind: "alert",
          text:
            reason === "daily_cap"
              ? "You have sent a few already today. Please try again tomorrow. Your message is still here."
              : "That was a lot at once. Try again in a minute. Your message is still here.",
        });
      } else {
        setNotice({ kind: "alert", text: "Could not send. Please try again in a moment. Your message is still here." });
      }
    } catch {
      setNotice({ kind: "alert", text: "Could not send. Check your connection and try again. Your message is still here." });
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <fieldset className="flex flex-col gap-1">
        <legend className={`${fieldLabel} mb-1`}>What is it about?</legend>
        {KINDS.map(([value, label]) => (
          <label key={value} className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
            <input
              type="radio"
              name={`${id}-kind`}
              value={value}
              checked={category === value}
              onChange={() => setCategory(value)}
              className="size-6 shrink-0 accent-ink"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-message`} className={fieldLabel}>
          Your message
        </label>
        <textarea
          id={`${id}-message`}
          ref={box}
          aria-invalid={notice?.kind === "alert" && !message.trim() ? true : undefined}
          value={message}
          maxLength={FEEDBACK_MESSAGE_MAX}
          onChange={(e) => setMessage(e.target.value)}
          aria-describedby={`${id}-hint`}
          className={textArea}
        />
        <p id={`${id}-hint`} className={hint}>
          Only this message, the kind you picked and the OnBeat version are sent. Nothing from your conversations or notes is attached.
        </p>
      </div>
      {/* aria-disabled, not disabled, so focus stays on the button while it sends. */}
      <button type="submit" aria-disabled={sending || undefined} className={`${primaryButton} self-start ${sending ? "cursor-wait opacity-60" : ""}`}>
        {sending ? "Sending..." : "Send feedback"}
      </button>
      {/* Both regions exist before they have text, so a screen reader announces the change. */}
      <p role="status" className={notice?.kind === "status" ? "flex items-start gap-3 rounded-card border-2 border-ink p-3 text-body" : "sr-only"}>
        {notice?.kind === "status" && (
          <>
            <CheckCircle aria-hidden="true" size={24} weight="fill" className="mt-0.5 shrink-0" />
            <span>{notice.text}</span>
          </>
        )}
      </p>
      <p role="alert" className={notice?.kind === "alert" ? "flex items-start gap-3 rounded-card border-2 border-danger p-3 text-body font-bold text-danger" : "sr-only"}>
        {notice?.kind === "alert" && (
          <>
            <WarningCircle aria-hidden="true" size={24} weight="fill" className="mt-0.5 shrink-0" />
            <span>{notice.text}</span>
          </>
        )}
      </p>
    </form>
  );
}
