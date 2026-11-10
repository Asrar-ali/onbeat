/**
 * What the browser and the server both know about the partner view. No server-only code and no
 * zod here: this file goes to the browser.
 */

/** What the person's device may publish, and what the other person's phone may type, are kept to these sizes. */
export const PUBLISH_TEXT_MAX = 1000;
export const TYPED_TEXT_MAX = 280;
export const PUBLISH_BATCH_MAX = 10;
export const CODE_PATTERN = /^[A-Z0-9]{6}$/;

/** Text from a request or an event: one line of words, no control characters, trimmed and cut to `max`. Null when nothing is left. */
export function cleanText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

/** What the person's device is told when a room is made. */
export interface CreatedRoom {
  code: string;
  hostToken: string;
  partnerKey: string;
  createdAt: number;
  expiresAt: number;
}

/** A line the other person typed, as it is labelled in the thread. `name` is who the person is talking with, when they have picked someone. */
export function typedByLabel(name: string | undefined): string {
  const who = name?.trim();
  return who ? `Typed by ${who}'s phone` : "Typed on their phone";
}

/** The other person's phone sends the room's key in this header, and the person's device its host token in the other. */
export const PARTNER_KEY_HEADER = "x-partner-key";
export const HOST_TOKEN_HEADER = "x-host-token";

/**
 * The link in the QR code. The key is in the fragment: the browser never sends a fragment to the
 * server, so the key stays out of server logs; the page reads it and sends it in a header.
 */
export function partnerLink(origin: string, room: { code: string; partnerKey: string }, name?: string): string {
  const who = cleanText(name, NAME_MAX);
  return `${origin.replace(/\/+$/, "")}/p/${room.code}#k=${encodeURIComponent(room.partnerKey)}${who ? `&n=${encodeURIComponent(who)}` : ""}`;
}

/** The sharer's name as it is shown on the other person's page. It travels in the link's fragment only: no server sees it. */
export const NAME_MAX = 40;

/** The sharer's name in a link's fragment ("#k=…&n=Raj"), or "" when there is none. */
export function nameFromHash(hash: string): string {
  return cleanText(new URLSearchParams(hash.replace(/^#/, "")).get("n"), NAME_MAX) ?? "";
}

/** The key in a link's fragment ("#k=…"), or "" when there is none. */
export function keyFromHash(hash: string): string {
  return new URLSearchParams(hash.replace(/^#/, "")).get("k") ?? "";
}

export const PARTNER_TIPS = [
  "Give them time. Ask one question at a time.",
  "Speak clearly and keep your sentences short.",
  "Look at them while you talk, and wait for their reply to come.",
  "If it is easier, type a message in the box. It shows on their screen.",
] as const;
