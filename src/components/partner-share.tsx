"use client";

import { useEffect, useRef, useState } from "react";
import type { PartnerRoomStatus } from "@/harness/partner/use-partner-room";
import { Sheet } from "./sheet";
import { dangerButton, hint, primaryButton, secondaryButton, textField } from "./ui";

/** What the share sheet needs from the room (see usePartnerRoom). */
export interface PartnerShareRoom {
  status: PartnerRoomStatus;
  message: string | null;
  code: string | null;
  link: string | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

const QUIET_ZONE = 4;

/**
 * The link as a QR code, drawn as one SVG path. The encoder (uqr, about 10 KB) is loaded only now,
 * when the sheet is open with a room, so it is not part of what the page downloads at first. The
 * colours are fixed: a scanner needs dark squares on a light ground in every theme.
 */
function QrCode({ text }: { text: string }) {
  const [rows, setRows] = useState<boolean[][] | null>(null);
  useEffect(() => {
    let current = true;
    void import("uqr").then(({ encode }) => {
      if (current) setRows(encode(text, { ecc: "M", border: 0 }).data);
    });
    return () => {
      current = false;
    };
  }, [text]);
  if (!rows) return <div aria-hidden="true" className="aspect-square w-full max-w-[16rem] self-center rounded-control bg-raised" />;
  const size = rows.length + QUIET_ZONE * 2;
  let d = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      if (!row[x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && row[end]) end++;
      d += `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  });
  return (
    <svg
      role="img"
      aria-label="QR code. Their phone scans it to open the link below."
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="aspect-square w-full max-w-[16rem] self-center rounded-control"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={d} fill="#000000" />
    </svg>
  );
}

/** Stop ends the room, and the partner needs a new code to come back, so it asks once. */
function StopSharing({ onStop, className }: { onStop: () => void; className?: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={`${secondaryButton} ${className ?? ""}`} onClick={() => setAsking(true)}>
        Stop sharing
      </button>
    );
  }
  return (
    <div role="group" aria-label="Stop sharing?" className="flex flex-col gap-3 rounded-control border-2 border-edge-strong p-3">
      <p role="alert" className="text-body font-bold">
        Stop sharing? They will need a new code to come back.
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" autoFocus className={dangerButton} onClick={onStop}>
          Yes, stop
        </button>
        <button type="button" className={secondaryButton} onClick={() => setAsking(false)}>
          Keep sharing
        </button>
      </div>
    </div>
  );
}

function Contents({ room, offTheRecord, onDone }: { room: PartnerShareRoom; offTheRecord: boolean; onDone: () => void }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const busy = room.status === "starting";
  const live = room.status === "live" && !!room.link;
  const statusLine = useRef<HTMLParagraphElement>(null);
  // Start sharing disappears when sharing is on: the focus goes to the new state, not to the top of the page.
  useEffect(() => {
    if (live) statusLine.current?.focus();
  }, [live]);

  if (!live || !room.link) {
    return (
      <div className="mx-auto flex w-full max-w-[40rem] flex-col gap-4">
        <p className="text-body">Show captions and the lines you speak on their phone. They can type back to you.</p>
        <details className="text-note text-muted">
          <summary className="min-h-12 cursor-pointer py-2 font-bold text-ink">How your words are kept</summary>
          <p className={hint}>
            Captions and the lines you speak are passed through OnBeat&apos;s server to their phone. They are deleted when you stop sharing, or after 2 hours at most. They are never logged. Off the record pauses sharing.
          </p>
        </details>
        {room.message && (
          <p role="alert" className="text-body font-bold">
            {room.message}
          </p>
        )}
        <button type="button" className={primaryButton} disabled={busy} onClick={() => void room.start()}>
          {busy ? "Starting…" : "Start sharing"}
        </button>
      </div>
    );
  }

  const link = room.link;
  return (
    <div className="mx-auto flex w-full max-w-[40rem] flex-col gap-4">
      <button type="button" className={primaryButton} onClick={onDone}>
        Done, back to talking
      </button>
      <p ref={statusLine} tabIndex={-1} role="status" className="text-body font-bold outline-offset-4">
        {offTheRecord ? "Paused. Off the record is on, so nothing is shared." : "Sharing is on. They see captions and your lines."}
      </p>
      <div className="flex flex-col gap-4 [@media(max-height:700px)]:[&_svg]:max-w-[10rem]">
        <QrCode text={link} />
      </div>
      <p className="text-body">Ask them to point their phone camera at the code.</p>
      <div className="flex flex-col gap-1">
        <label htmlFor="partner-link" className="text-label font-bold">
          Link for their phone
        </label>
        <input id="partner-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} className={textField} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={secondaryButton}
          onClick={() => {
            if (!navigator.clipboard?.writeText) return setCopied("no");
            void navigator.clipboard.writeText(link).then(() => setCopied("yes"), () => setCopied("no"));
          }}
        >
          Copy link
        </button>
        <p role="status" className="text-body font-bold">
          {copied === "yes" ? "Link copied." : copied === "no" ? "Couldn’t copy. Select the link and copy it." : ""}
        </p>
      </div>
      <p className="text-label">
        Room code: <strong className="font-extrabold tracking-widest text-ink">{room.code}</strong>
      </p>
      <details className="text-note text-muted">
        <summary className="min-h-12 cursor-pointer py-2 font-bold text-ink">More about sharing</summary>
        <div className="flex flex-col gap-2">
          <p className={hint}>Your name is in the link, so their page can say who is sharing. The name does not go to OnBeat&apos;s server.</p>
          <p className={hint}>If they type a message, it appears in your conversation, marked as typed on their phone. Sharing stays on until you stop it. The bar at the top of your screen has Pause and Stop.</p>
          <p className={hint}>The room closes after 2 hours.</p>
        </div>
      </details>
      {room.message && (
        <p role="alert" className="text-body font-bold">
          {room.message}
        </p>
      )}
      <StopSharing onStop={() => void room.stop()} />
    </div>
  );
}

/** What the Share entry in the top bar is called, and what it is called while a room is live. */
export const SHARE_LABEL = "Share on their phone";
export const SHARING_LABEL = "Sharing on their phone";

/** The sheet the Share entry (in More, or a phone’s menu) opens. */
export function PartnerShareSheet({ open, onClose, room, offTheRecord }: { open: boolean; onClose: () => void; room: PartnerShareRoom; offTheRecord: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title={SHARE_LABEL} closeLabel="Close sharing">
      <Contents room={room} offTheRecord={offTheRecord} onDone={onClose} />
    </Sheet>
  );
}

/**
 * The bar that stays on the conversation screen while a room is live, so sharing is never out of sight:
 * "Sharing on. Maria can see your words." with Pause (off the record) and Stop. Mount it above the
 * conversation, where `sharing` is true: `{sharing && <SharingBar name={pickedPartner} paused={settings.offTheRecord} onPause={...} onStop={() => void partnerRoom.stop()} />}`.
 * `name` is who the person is talking with, when picked; without one it says "They".
 */
export function SharingBar({ name, paused, onPause, onStop }: { name?: string; paused: boolean; onPause: () => void; onStop: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <section aria-label="Sharing" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b-2 border-partner bg-surface px-4 py-2">
      <p role="status" className="min-w-0 basis-full text-label font-bold min-[480px]:basis-0 min-[480px]:flex-1">
        {asking ? "Stop sharing? They will need a new code." : paused ? `Sharing paused. ${name ?? "They"} cannot see your words.` : `Sharing on. ${name ?? "They"} can see your words.`}
      </p>
      {asking ? (
        <>
          <button type="button" autoFocus className={`${dangerButton} flex-1 min-[480px]:flex-none`} onClick={onStop}>
            Yes, stop
          </button>
          <button type="button" className={`${secondaryButton} flex-1 min-[480px]:flex-none`} onClick={() => setAsking(false)}>
            Keep sharing
          </button>
        </>
      ) : (
        <>
          <button type="button" className={`${secondaryButton} flex-1 min-[480px]:flex-none`} aria-pressed={paused} aria-label={paused ? "Resume sharing" : "Pause sharing"} onClick={onPause}>
            {paused ? "Resume" : "Pause"}
          </button>
          {/* Well apart from Pause: ending the room is not a step you can take back. */}
          <button type="button" className={`${secondaryButton} ml-6 flex-1 min-[480px]:flex-none`} aria-label="Stop sharing" onClick={() => setAsking(true)}>
            Stop
          </button>
        </>
      )}
    </section>
  );
}
