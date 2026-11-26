"use client";

import { useEffect, useState } from "react";
import { fetchWithSession } from "@/lib/session-client";

/**
 * Which service the server uses for Clearer captions, so the words on screen name the one actually in use. It is
 * learned from the `x-onbeat-captions` header of a caption that came back, or by asking GET /api/transcribe (a name
 * and nothing else, no quota cost) when a sheet or panel that describes captions is open. Unknown or failing counts as
 * unknown: nothing is claimed that was not confirmed.
 */
export type CaptionServiceName = "elevenlabs" | "deepgram" | null;

/** The header a caption answer carries, naming the service that gave the text. */
export const CAPTION_SERVICE_HEADER = "x-onbeat-captions";

let known: CaptionServiceName = null;
let asked = false;
let asking: Promise<CaptionServiceName> | null = null;
const listeners = new Set<() => void>();

function parse(value: unknown): CaptionServiceName {
  return value === "elevenlabs" || value === "deepgram" ? value : null;
}

/** Records what the server said. */
export function setCaptionService(value: CaptionServiceName): void {
  asked = true;
  if (known === value) return;
  known = value;
  for (const cb of [...listeners]) cb();
}

/** Reads the header of a caption answer and keeps the service it names. */
export function noteCaptionHeader(res: Response): void {
  const service = parse(res.headers.get(CAPTION_SERVICE_HEADER));
  if (service) setCaptionService(service);
}

/** Asks the server once. A refused or failed ask is not remembered, so the next sheet asks again. */
export function loadCaptionService(): Promise<CaptionServiceName> {
  if (asked) return Promise.resolve(known);
  asking ??= (async () => {
    try {
      const res = await fetchWithSession("/api/transcribe");
      if (!res.ok) return known;
      const data = (await res.json()) as { service?: unknown };
      setCaptionService(parse(data.service));
      return known;
    } catch {
      return known;
    } finally {
      asking = null;
    }
  })();
  return asking;
}

/** The service if it is known, else null. */
export function captionServiceKnown(): CaptionServiceName {
  return known;
}

/** For tests. */
export function resetCaptionService(value: CaptionServiceName = null): void {
  known = value;
  asked = value !== null;
  asking = null;
}

/** The service in use, once known. `ask`: if it is not known yet, ask the server now (a sheet or panel is open that says where captions go). */
export function useCaptionService(ask = false): CaptionServiceName {
  const [service, setService] = useState<CaptionServiceName>(known);
  useEffect(() => {
    const sync = () => setService(known);
    listeners.add(sync);
    sync();
    return () => void listeners.delete(sync);
  }, []);
  useEffect(() => {
    if (ask) void loadCaptionService();
  }, [ask]);
  return service;
}
