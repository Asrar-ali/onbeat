"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { emergencyNumber } from "@/harness/emergency/numbers";
import { canSpeak, speakEmergency } from "@/harness/emergency/speak";
import { DEFAULT_EMERGENCY_MESSAGE, loadEmergency } from "@/harness/emergency/store";
import { openBrowserRegistry } from "@/lib/profiles/registry";
import { reportError } from "@/lib/monitoring/report-client";
import { CallEmergency } from "./emergency-card";
import { dangerButton, primaryButton, screenCard, secondaryButton } from "./ui";

interface Leave {
  label: string;
  onLeave: () => void;
}

/**
 * Emergency for when the whole app has fallen over: the open profile's own message (the default if it
 * cannot be read, whatever the reason), one press to say it, and the call link that asks before it dials.
 * It must never throw itself, so everything that touches storage sits in a try.
 */
export function EmergencyFallback({ autoFocus = true }: { autoFocus?: boolean } = {}) {
  const say = useRef<HTMLButtonElement>(null);
  const [message, setMessage] = useState(DEFAULT_EMERGENCY_MESSAGE);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let current = true;
    (async () => {
      try {
        const registry = await openBrowserRegistry();
        const id = registry.active()?.id;
        if (id) {
          const card = await loadEmergency(id, registry.keyValue);
          if (current) setMessage(card.message);
        }
      } catch {
        // The default words are better than none.
      }
      if (current) setReady(true);
    })();
    // A storage that never answers must not leave the button dead.
    const timer = setTimeout(() => current && setReady(true), 1500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, []);
  // Focus goes to the emergency button as soon as it can be pressed, so a switch mapped to Space or Enter reaches it without the scanning provider.
  useEffect(() => {
    if (ready && autoFocus) say.current?.focus();
  }, [ready, autoFocus]);
  const lang = typeof navigator === "undefined" ? "" : (navigator.language ?? "");
  return (
    <div className="flex flex-col gap-3 rounded-card border-2 border-ink bg-raised p-4">
      <p className="text-note font-bold text-muted">In an emergency</p>
      <p className="text-reply font-bold break-words">{message}</p>
      {canSpeak() && (
        <button ref={say} type="button" disabled={!ready} onClick={() => speakEmergency(message, lang)} className={`${dangerButton} min-h-16 text-reply`}>
          Say emergency message
        </button>
      )}
      <CallEmergency number={emergencyNumber(lang)} />
    </div>
  );
}

/** The card that takes the place of a part of the app that stopped working. Focus goes to Try again, because what had it is gone. */
function Failed({ onRetry, leave, emergency, stale }: { onRetry: () => void; leave?: Leave; emergency?: boolean; stale?: boolean }) {
  const retry = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!emergency) retry.current?.focus();
  }, [emergency]);
  // The root one has nothing around it to give it side room, so it brings its own; a part of a screen sits inside the screen's padding.
  const card = emergency
    ? "mx-auto w-full rounded-card border border-edge bg-surface p-5 shadow-tray sm:p-8"
    : screenCard;
  const section = (
    <section role="alert" className={`${card} flex max-w-3xl flex-col gap-4`}>
      {emergency && (
        <p className="flex items-center gap-2 text-section font-bold tracking-tight" translate="no">
          <span aria-hidden="true" className="size-3 rounded-full bg-cue" />
          OnBeat
        </p>
      )}
      <p className="text-body font-bold">Something went wrong. Your conversation is safe.</p>
      {stale && <p className="text-note text-muted">The screen could not load. Check your connection, then reload.</p>}
      <div className="flex flex-wrap gap-3">
        <button ref={retry} type="button" onClick={onRetry} className={primaryButton}>
          {stale ? "Reload" : "Try again"}
        </button>
        {leave && (
          <button type="button" onClick={leave.onLeave} className={secondaryButton}>
            {leave.label}
          </button>
        )}
      </div>
      {emergency && <EmergencyFallback />}
    </section>
  );
  return emergency ? <div className="p-4 sm:p-6">{section}</div> : section;
}

/** A screen's code that could not be fetched (a deploy replaced it, or the network dropped). The loader remembers the failure, so only a reload gets it again. */
export function isLoadFailure(error: unknown): boolean {
  const e = error as { name?: unknown; message?: unknown } | null;
  const text = `${typeof e?.name === "string" ? e.name : ""} ${typeof e?.message === "string" ? e.message : ""}`;
  return /ChunkLoadError|Loading chunk|Failed to load chunk|dynamically imported module|Importing a module script failed/i.test(text);
}

/**
 * Catches a part of the app that throws while it draws, tells the server what kind of error it was
 * (name, scrubbed message, file:line; see lib/monitoring), and shows "Something went wrong. Your
 * conversation is safe." with Try again in its place. Only the part inside it is replaced: what is
 * outside keeps its state, and the children are not remounted unless they failed. Try again draws
 * them again, from fresh; when what failed was fetching a screen's code, drawing again would only
 * get the same remembered failure, so it reloads the page (the conversation is restored from the device). `emergency` (the root one) also offers the person's emergency message and the call link, so a crash never takes Emergency away. `leave` adds a second button for a screen the person opened from another.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; leave?: Leave; reload?: () => void; emergency?: boolean }, { failed: boolean; stale: boolean }> {
  state = { failed: false, stale: false };

  static getDerivedStateFromError(error: unknown): { failed: boolean; stale: boolean } {
    return { failed: true, stale: isLoadFailure(error) };
  }

  componentDidCatch(error: unknown): void {
    reportError(error);
  }

  private retry = () => {
    if (this.state.stale) (this.props.reload ?? (() => window.location.reload()))();
    else this.setState({ failed: false });
  };

  render() {
    return this.state.failed ? <Failed onRetry={this.retry} leave={this.props.leave} emergency={this.props.emergency} stale={this.state.stale} /> : this.props.children;
  }
}
