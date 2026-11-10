"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/monitoring/report-client";

/**
 * Reports the errors no error boundary sees: one thrown in an event handler or a timer, and a
 * promise that failed and that nothing was waiting for. It renders nothing. What is sent is the
 * same content-free report as the boundary's (see lib/monitoring/scrub.ts).
 */
export function ErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => reportError(event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => reportError(event.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
