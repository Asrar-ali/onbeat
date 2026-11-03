"use client";

import { Component, useEffect, useRef, type ReactNode } from "react";
import { reportError } from "@/lib/monitoring/report-client";
import { primaryButton, screenCard, secondaryButton } from "./ui";

interface Leave {
  label: string;
  onLeave: () => void;
}

/** The card that takes the place of a part of the app that stopped working. Focus goes to Try again, because what had it is gone. */
function Failed({ onRetry, leave }: { onRetry: () => void; leave?: Leave }) {
  const retry = useRef<HTMLButtonElement>(null);
  useEffect(() => retry.current?.focus(), []);
  return (
    <section role="alert" className={`${screenCard} flex max-w-3xl flex-col gap-4`}>
      <p className="text-body font-bold">Something went wrong. Your conversation is safe.</p>
      <div className="flex flex-wrap gap-3">
        <button ref={retry} type="button" onClick={onRetry} className={primaryButton}>
          Try again
        </button>
        {leave && (
          <button type="button" onClick={leave.onLeave} className={secondaryButton}>
            {leave.label}
          </button>
        )}
      </div>
    </section>
  );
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
 * get the same remembered failure, so it reloads the page (the conversation is restored from the device). `leave` adds a second button for a screen the person opened from another.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; leave?: Leave; reload?: () => void }, { failed: boolean; stale: boolean }> {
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
    return this.state.failed ? <Failed onRetry={this.retry} leave={this.props.leave} /> : this.props.children;
  }
}
