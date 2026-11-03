"use client";

import { QrCode as QrIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { PartnerRoomStatus } from "@/harness/partner/use-partner-room";
import { Sheet } from "./sheet";
import { hint, primaryButton, secondaryButton, textField } from "./ui";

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

function Contents({ room, offTheRecord }: { room: PartnerShareRoom; offTheRecord: boolean }) {
  const [copied, setCopied] = useState(false);
  const busy = room.status === "starting";

  if (room.status !== "live" || !room.link) {
    return (
      <div className="mx-auto flex w-full max-w-[40rem] flex-col gap-4">
        <p className="text-body">
          Show captions of what they say, and the lines you speak, on their phone. They scan a code. They can also type a message to you.
        </p>
        <p className={hint}>
          While sharing is on, captions and the lines you speak are passed through OnBeat&apos;s server to their phone. They are deleted when you stop sharing, or after 2 hours at most. They are never logged. Off the record pauses sharing.
        </p>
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
      <p className="text-body font-bold">{offTheRecord ? "Paused. Off the record is on, so nothing is shared." : "Sharing is on. They see captions and your lines."}</p>
      <QrCode text={link} />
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
            void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false));
          }}
        >
          Copy link
        </button>
        <p role="status" className={hint}>
          {copied ? "Link copied." : ""}
        </p>
      </div>
      <p className={hint}>
        Room code: <strong className="text-ink tracking-widest">{room.code}</strong>. The room closes after 2 hours.
      </p>
      {room.message && (
        <p role="alert" className="text-body font-bold">
          {room.message}
        </p>
      )}
      <button type="button" className={secondaryButton} onClick={() => void room.stop()}>
        Stop sharing
      </button>
    </div>
  );
}

/** The Share button for the top bar (a round icon button like Settings; dark while sharing) and the sheet it opens. */
export function PartnerShare({ room, offTheRecord }: { room: PartnerShareRoom; offTheRecord: boolean }) {
  const [open, setOpen] = useState(false);
  const live = room.status === "live";
  return (
    <>
      <button
        type="button"
        aria-label={live ? "Sharing on their phone" : "Share on their phone"}
        title={live ? "Sharing on their phone" : "Share on their phone"}
        onClick={() => setOpen(true)}
        // Round like the Settings button beside it, so the top bar keeps to one row.
        className={`grid size-12 shrink-0 place-items-center rounded-full border-2 shadow-lift transition-[border-color] duration-150 hover:border-ink ${
          live ? "border-ink bg-ink text-ground" : "border-edge bg-raised"
        }`}
      >
        <QrIcon aria-hidden="true" size={22} weight={live ? "fill" : "regular"} />
      </button>
      <PartnerShareSheet open={open} onClose={() => setOpen(false)} room={room} offTheRecord={offTheRecord} />
    </>
  );
}

/** The sheet itself, for a screen that opens it from a menu instead of from the Share button. */
export function PartnerShareSheet({ open, onClose, room, offTheRecord }: { open: boolean; onClose: () => void; room: PartnerShareRoom; offTheRecord: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title="Share on their phone" closeLabel="Close sharing">
      <Contents room={room} offTheRecord={offTheRecord} />
    </Sheet>
  );
}
