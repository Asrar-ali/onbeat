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

/**
 * Catches a part of the app that throws while it draws, tells the server what kind of error it was
 * (name, scrubbed message, file:line; see lib/monitoring), and shows "Something went wrong. Your
 * conversation is safe." with Try again in its place. Only the part inside it is replaced: what is
 * outside keeps its state, and the children are not remounted unless they failed. Try again draws
 * them again, from fresh. `leave` adds a second button for a screen the person opened from another.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; leave?: Leave }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    reportError(error);
  }

  private retry = () => this.setState({ failed: false });

  render() {
    return this.state.failed ? <Failed onRetry={this.retry} leave={this.props.leave} /> : this.props.children;
  }
}
