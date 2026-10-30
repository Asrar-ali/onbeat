"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PARTNER_TIPS, TYPED_TEXT_MAX } from "@/harness/partner/protocol";
import { hint, primaryButton } from "./ui";

type Connection = "connecting" | "live" | "reconnecting" | "ended" | "invalid" | "paused";

const NOT_RIGHT = "This link isn't right. Ask them to show the code again.";
const TYPING_SHOWN_MS = 4000;
/** A dropped connection is only mentioned when it stays down this long; the browser usually mends it at once. */
const RECONNECT_SHOWN_AFTER_MS = 3000;
const LINES_SHOWN = 50;
const CLOSED = 2;

interface Line {
  id: number;
  text: string;
}

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: "Connecting…",
  live: "",
  reconnecting: "Reconnecting…",
  ended: "This conversation has ended",
  invalid: NOT_RIGHT,
  paused: "Sharing is paused. Try again later.",
};

/**
 * The other person's page: live captions of what they say, the lines the person speaks, a typing
 * signal, tips, and a box to type a message to the person. It has no OnBeat session; the link's
 * key is all it holds, and it asks for nothing from the person's device.
 */
export function PartnerView({ code, partnerKey }: { code: string; partnerKey: string }) {
  const url = `/api/partner/${code}?k=${encodeURIComponent(partnerKey)}`;
  const [connection, setConnection] = useState<Connection>(partnerKey ? "connecting" : "invalid");
  const [caption, setCaption] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nextId = useRef(0);

  const [message, setMessage] = useState("");
  const [sendState, setSendState] = useState<"idle" | "sending" | "sent" | "failed" | "slow">("idle");

  useEffect(() => {
    if (!partnerKey || typeof EventSource === "undefined") return;
    let finished = false;
    let downTimer: ReturnType<typeof setTimeout> | undefined;
    const source = new EventSource(url);

    const finish = (next: Connection) => {
      finished = true;
      clearTimeout(downTimer);
      source.close();
      setConnection(next);
    };

    source.onopen = () => {
      clearTimeout(downTimer);
      setConnection("live");
    };
    source.onmessage = (e) => {
      clearTimeout(downTimer);
      setConnection((c) => (c === "ended" ? c : "live"));
      let event: { t?: string; text?: string };
      try {
        event = JSON.parse(e.data);
      } catch {
        return;
      }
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
        case "ended":
          clearTimeout(typingTimer.current);
          setTyping(false);
          finish("ended");
          break;
      }
    };
    source.onerror = () => {
      if (finished) return;
      if (source.readyState === CLOSED) {
        // The server refused (the browser does not say why): ask once to find out.
        void fetch(url, { headers: { accept: "text/event-stream" } })
          .then((res) => {
            void res.body?.cancel().catch(() => {});
            if (res.status === 403) finish("invalid");
            else if (res.status === 404 || res.status === 410) finish("ended");
            else if (res.status === 503) finish("paused");
            else setConnection("reconnecting");
          })
          .catch(() => setConnection("reconnecting"));
        return;
      }
      clearTimeout(downTimer);
      downTimer = setTimeout(() => setConnection((c) => (c === "live" || c === "connecting" ? "reconnecting" : c)), RECONNECT_SHOWN_AFTER_MS);
    };
    return () => {
      finished = true;
      clearTimeout(downTimer);
      clearTimeout(typingTimer.current);
      source.close();
    };
  }, [url, partnerKey]);

  const send = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const text = message.trim();
      if (!text || sendState === "sending") return;
      setSendState("sending");
      try {
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
        if (res.ok) {
          setMessage("");
          setSendState("sent");
        } else if (res.status === 410 || res.status === 404) {
          setConnection("ended");
          setSendState("idle");
        } else setSendState(res.status === 429 ? "slow" : "failed");
      } catch {
        setSendState("failed");
      }
    },
    [message, sendState, url],
  );

  const ended = connection === "ended" || connection === "invalid" || connection === "paused";
  const status = CONNECTION_TEXT[connection];

  return (
    <main id="main" className="mx-auto flex w-full max-w-[44rem] flex-col gap-6 px-4 py-6 pb-[calc(env(safe-area-inset-bottom)+2rem)]">
      <header className="flex flex-col gap-2">
        <p className="text-label font-bold text-muted" translate="no">
          OnBeat
        </p>
        <h1 className="text-reply font-bold">Live conversation</h1>
        <p role="status" aria-label="Connection" className={`text-body ${ended ? "font-bold" : "text-muted"} min-h-[1.875rem]`}>
          {status}
        </p>
      </header>

      <section aria-labelledby="captions-heading" className="flex flex-col gap-2 border-l-4 border-partner pl-4">
        <h2 id="captions-heading" className="text-label font-bold text-partner">
          Captions
        </h2>
        <p className="text-label text-muted">What the app heard you say.</p>
        <p className={`min-h-[5rem] [overflow-wrap:anywhere] ${caption ? "text-caption font-medium" : "text-body text-muted"}`}>
          {caption || "Captions appear here when you speak."}
        </p>
      </section>

      <section id="replies" tabIndex={-1} aria-labelledby="replies-heading" className="flex flex-col gap-3">
        <h2 id="replies-heading" className="text-label font-bold">
          Their replies
        </h2>
        <div role="log" aria-labelledby="replies-heading" className="flex flex-col gap-3">
          {lines.length === 0 ? (
            <p className="text-body text-muted">Their replies appear here.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {lines.map((line) => (
                <li key={line.id} className="max-w-[92%] self-end rounded-[1.25rem] rounded-br-md bg-bubble px-4 py-3 text-caption text-on-bubble shadow-lift [overflow-wrap:anywhere]">
                  {line.text}
                </li>
              ))}
            </ol>
          )}
        </div>
        <p role="status" aria-label="Typing" className="min-h-[1.875rem] text-body text-muted">
          {typing ? "They are typing…" : null}
        </p>
      </section>

      {ended ? null : (
        <section aria-labelledby="type-heading" className="flex flex-col gap-2">
          <h2 id="type-heading" className="text-label font-bold">
            Type it to me
          </h2>
          <form onSubmit={(e) => void send(e)} className="flex flex-col gap-3">
            <label htmlFor="partner-message" className="text-body">
              Your message
            </label>
            <textarea
              id="partner-message"
              value={message}
              maxLength={TYPED_TEXT_MAX}
              rows={3}
              onChange={(e) => {
                setMessage(e.target.value);
                if (sendState !== "sending") setSendState("idle");
              }}
              className="min-h-28 w-full rounded-control border-2 border-muted bg-raised px-4 py-3 text-body text-ink placeholder:text-muted"
            />
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={primaryButton} disabled={sendState === "sending"}>
                Send
              </button>
              <p role="status" className={hint}>
                {sendState === "sent" ? "Sent." : null}
              </p>
              {sendState === "failed" || sendState === "slow" ? (
                <p role="alert" className="text-body font-bold">
                  {sendState === "slow" ? "Too many messages. Wait a moment." : "Couldn't send. Try again."}
                </p>
              ) : null}
            </div>
          </form>
        </section>
      )}

      <section aria-labelledby="tips-heading" className="flex flex-col gap-2 rounded-control border-2 border-edge bg-surface p-4">
        <h2 id="tips-heading" className="text-label font-bold">
          Tips for talking with them
        </h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-body">
          {PARTNER_TIPS.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </section>
    </main>
  );
}
