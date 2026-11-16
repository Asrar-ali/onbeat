"use client";

import "@/lib/zod-client";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { keyFromHash, nameFromHash, PARTNER_KEY_HEADER, PARTNER_TIPS, TYPED_TEXT_MAX } from "@/harness/partner/protocol";
import { followStream } from "@/harness/partner/sse-client";
import { hint, primaryButton } from "./ui";

type Connection = "connecting" | "live" | "reconnecting" | "unavailable" | "ended" | "gone" | "invalid";

const TYPING_SHOWN_MS = 4000;
/** A dropped connection is only mentioned when it stays down this long; it is usually mended at once. */
const DOWN_SHOWN_AFTER_MS = 3000;
const LINES_SHOWN = 50;

interface Line {
  id: number;
  text: string;
  /** Typed on this page, so it sits on the right, where the reader's own words go. */
  mine?: boolean;
}

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: "Connecting…",
  live: "",
  reconnecting: "Reconnecting…",
  unavailable: "Sharing isn't available right now. Trying again…",
  ended: "This conversation has ended. Thank you.",
  gone: "This conversation has ended, or this link isn't right.",
  invalid: "This link isn't right. Ask them to show the code again.",
};

/** What the page calls the person sharing when the link carries no name. */
export const UNNAMED_SHARER = "The person sharing";

/**
 * The page's words, from the point of view of the person who opened it. `name` is the sharer's name
 * from the link; without one the words say "they" and "the person sharing".
 */
export function partnerCopy(name: string) {
  const who = name || UNNAMED_SHARER;
  const them = name || "them";
  return {
    who,
    heading: (ended: boolean) => (name ? `${name} ${ended ? "shared" : "is sharing"} this conversation with you.` : `This conversation ${ended ? "was" : "is being"} shared with you.`),
    intro: name ? `You can read what ${name} says here, and type back below.` : "You can read what they say here, and type back below.",
    pausedText: `${who} paused sharing. It starts again by itself.`,
    capturesHeading: "What you said",
    capturesHint: name ? `What ${name}'s phone heard you say.` : "What their phone heard you say.",
    capturesEmpty: "Your words appear here when you speak.",
    repliesHeading: "The conversation",
    repliesEmpty: name ? `What ${name} says back appears here.` : "What they say back appears here.",
    typing: name ? `${name} is typing\u2026` : "They are typing\u2026",
    typeHeading: `Type to ${them}`,
    typePaused: name ? `${name} paused sharing. You can type again when sharing starts again.` : "Sharing is paused. You can type again when it starts again.",
    typeHint: name ? `This shows on ${name}'s phone.` : "This shows on their phone.",
    sent: `Sent to ${them}.`,
    tipsHeading: `Tips for talking with ${them}`,
    footer: `Your words, what you type and what ${name || "they"} ${name ? "says" : "say"} pass through OnBeat's server while sharing is on. They are deleted when sharing stops.`,
  };
}

const subscribeHash = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/**
 * The other person's page: live captions of what they say, the lines the person speaks, a typing
 * signal, tips, and a box to type a message to the person. It has no OnBeat session; the room's key
 * is all it holds. The key is in the link's fragment (#k=…), which the browser never sends to a
 * server, and the page sends it in a header. `partnerKey` is for tests; the page reads the fragment.
 */
export function PartnerView({ code, partnerKey, sharerName }: { code: string; partnerKey?: string; sharerName?: string }) {
  // null until the page is in the browser, so the server's page never claims the link is wrong.
  const fromLink = useSyncExternalStore<string | null>(subscribeHash, () => keyFromHash(window.location.hash), () => null);
  const key = partnerKey ?? fromLink;
  const fromLinkName = useSyncExternalStore<string>(subscribeHash, () => nameFromHash(window.location.hash), () => "");
  const copy = partnerCopy(sharerName ?? fromLinkName);
  const url = `/api/partner/${code}`;

  const [connection, setConnection] = useState<Connection>("connecting");
  const [sharingPaused, setSharingPaused] = useState(false);
  const [caption, setCaption] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nextId = useRef(0);

  const [message, setMessage] = useState("");
  const [sendState, setSendState] = useState<"idle" | "sending" | "sent" | "failed" | "slow" | "paused">("idle");

  useEffect(() => {
    if (!key) return;
    let downTimer: ReturnType<typeof setTimeout> | undefined;
    const stop = followStream({
      url,
      headers: { [PARTNER_KEY_HEADER]: key },
      onOpen: () => {
        clearTimeout(downTimer);
        setConnection((c) => (c === "ended" || c === "gone" ? c : "live"));
      },
      onDown: (status) => {
        clearTimeout(downTimer);
        downTimer = setTimeout(() => setConnection(status === 503 ? "unavailable" : "reconnecting"), DOWN_SHOWN_AFTER_MS);
      },
      onGone: () => {
        clearTimeout(downTimer);
        setConnection("gone");
      },
      onEnded: () => {
        clearTimeout(downTimer);
        clearTimeout(typingTimer.current);
        setTyping(false);
        setConnection("ended");
      },
      onEvent: (event) => {
        clearTimeout(downTimer);
        switch (event.t) {
          case "caption":
            setCaption(event.text ?? "");
            break;
          case "spoken":
            if (event.text) setLines((all) => [...all, { id: nextId.current++, text: event.text! }].slice(-LINES_SHOWN));
            clearTimeout(typingTimer.current);
            setTyping(false);
            break;
          case "typing":
            setTyping(true);
            clearTimeout(typingTimer.current);
            typingTimer.current = setTimeout(() => setTyping(false), TYPING_SHOWN_MS);
            break;
          case "paused":
            setSharingPaused(event.text === "on");
            if (event.text === "on") {
              // Nothing from while it is paused, and nothing stale to read as if it were live.
              setCaption("");
              clearTimeout(typingTimer.current);
              setTyping(false);
            }
            break;
        }
      },
    });
    return () => {
      clearTimeout(downTimer);
      clearTimeout(typingTimer.current);
      stop();
    };
  }, [url, key]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = message.trim();
    if (!text || !key || sendState === "sending") return;
    setSendState("sending");
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", [PARTNER_KEY_HEADER]: key }, body: JSON.stringify({ text }) });
      if (res.ok) {
        setMessage("");
        setSendState("sent");
        const id = nextId.current++;
        setLines((all) => [...all, { id, text, mine: true }].slice(-LINES_SHOWN));
      } else if (res.status === 410) {
        setConnection("ended");
        setSendState("idle");
      } else if (res.status === 404) {
        setConnection("gone");
        setSendState("idle");
      } else setSendState(res.status === 429 ? "slow" : res.status === 409 ? "paused" : "failed");
    } catch {
      setSendState("failed");
    }
  };

  const effective: Connection = key === "" ? "invalid" : connection;
  const over = effective === "ended" || effective === "gone" || effective === "invalid";
  const status = effective === "live" && sharingPaused ? copy.pausedText : CONNECTION_TEXT[effective];
  const paused = effective === "live" && sharingPaused;
  const unclear = effective === "gone" || effective === "invalid";

  return (
    <main id="main" className="mx-auto flex w-full max-w-[44rem] flex-col gap-6 px-4 py-6 pb-[calc(env(safe-area-inset-bottom)+2rem)]">
      <header className="flex flex-col gap-2">
        <p className="flex items-center gap-2 text-xl font-extrabold tracking-tight" translate="no">
          <span aria-hidden="true" className="size-3 rounded-full bg-cue shadow-[0_0_0_3px_color-mix(in_srgb,var(--cue)_25%,transparent)]" />
          OnBeat
        </p>
        <h1 className="text-reply font-bold">{unclear ? "Live conversation" : copy.heading(effective === "ended")}</h1>
        {over ? null : <p className="text-body">{copy.intro}</p>}
        {unclear ? (
          // A heading, so it is read as the page's message; the way out is a button, not just the logo.
          <>
            <div role="status" aria-label="Connection">
              <h2 className="text-reply font-bold">{status}</h2>
            </div>
            <a href="/" className={`${primaryButton} mt-2 self-start`}>
              Go to OnBeat
            </a>
          </>
        ) : (
          <p role="status" aria-label="Connection" className={`text-body ${over || sharingPaused ? "font-bold" : "text-muted"} ${status ? "" : "-mt-2"}`}>
            {status}
          </p>
        )}
        {effective === "ended" ? <p className="text-body">You can close this page.</p> : null}
      </header>

      {over && !caption ? null : (
      <section aria-labelledby="captions-heading" className="flex flex-col gap-2 rounded-card border border-l-4 border-edge border-l-partner bg-surface p-4 shadow-lift">
        <h2 id="captions-heading" className="text-label font-bold text-partner">
          {copy.capturesHeading}
        </h2>
        <p className="text-label text-muted">{copy.capturesHint}</p>
        <p aria-live="polite" className={`min-h-[5rem] [overflow-wrap:anywhere] ${caption ? "text-caption font-medium" : "text-body text-muted"}`}>
          {caption || copy.capturesEmpty}
        </p>
      </section>
      )}

      {over && lines.length === 0 ? null : (
      <section id="replies" tabIndex={-1} aria-labelledby="replies-heading" className="flex flex-col gap-3">
        <h2 id="replies-heading" className="text-label font-bold">
          {copy.repliesHeading}
        </h2>
        <div role="log" aria-labelledby="replies-heading" className="flex flex-col gap-3">
          {lines.length === 0 ? (
            over ? null : <p className="text-body text-muted">{copy.repliesEmpty}</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {lines.map((line) => (
                <li
                  key={line.id}
                  className={`max-w-[92%] px-4 py-3 text-caption [overflow-wrap:anywhere] ${
                    line.mine
                      ? "self-end rounded-bubble rounded-br-md border-2 border-partner bg-surface text-ink"
                      : "self-start rounded-bubble rounded-bl-md bg-bubble text-on-bubble shadow-lift"
                  }`}
                >
                  {line.mine ? <span className="sr-only">You wrote: </span> : null}
                  {line.text}
                </li>
              ))}
            </ol>
          )}
        </div>
        <p role="status" aria-label="Typing" className="min-h-[1.875rem] text-body text-muted">
          {typing ? copy.typing : null}
        </p>
      </section>
      )}

      {over ? null : (
        <section aria-labelledby="type-heading" className="flex flex-col gap-2">
          <h2 id="type-heading" className="text-label font-bold">
            {copy.typeHeading}
          </h2>
          <form onSubmit={(e) => void send(e)} className="flex flex-col gap-3">
            <label htmlFor="partner-message" className="sr-only">
              Your message
            </label>
            <textarea
              id="partner-message"
              value={message}
              maxLength={TYPED_TEXT_MAX}
              disabled={paused}
              aria-describedby={paused ? "partner-paused" : undefined}
              rows={3}
              onChange={(e) => {
                setMessage(e.target.value);
                if (sendState !== "sending") setSendState("idle");
              }}
              className="min-h-28 w-full rounded-control border-2 border-muted bg-raised px-4 py-3 text-body text-ink placeholder:text-muted"
            />
            <p id="partner-paused" className={paused ? "text-body font-bold" : hint}>
              {paused ? copy.typePaused : copy.typeHint}
            </p>
            <div className="flex flex-col gap-3">
              <button type="submit" className={`${primaryButton} min-h-14 w-full`} disabled={sendState === "sending" || paused}>
                Send
              </button>
              <p role="status" className={`${hint} min-h-6`}>
                {sendState === "sent" ? copy.sent : null}
              </p>
              {sendState === "failed" || sendState === "slow" || sendState === "paused" ? (
                <p role="alert" className="text-body font-bold">
                  {sendState === "slow" ? "Too many messages. Wait a moment." : sendState === "paused" ? "Sharing is paused, so your message wasn't sent." : "Couldn't send. Try again."}
                </p>
              ) : null}
            </div>
          </form>
        </section>
      )}

      {over ? null : (
      <section aria-labelledby="tips-heading" className="flex flex-col gap-2 rounded-card border border-edge bg-surface p-4">
        <h2 id="tips-heading" className="text-label font-bold">
          {copy.tipsHeading}
        </h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-body">
          {PARTNER_TIPS.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </section>
      )}
      {unclear ? null : <p className={hint}>{copy.footer}</p>}
    </main>
  );
}
