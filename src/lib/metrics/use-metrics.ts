"use client";

import { useCallback, useEffect, useState } from "react";
import { summarize, type MetricsSummary } from "./derive";
import { clearEvents, readEvents } from "./store";

/**
 * The last seven days of the log, read each time `open` turns on (the Settings drawer opening) so the
 * numbers are current. Null until the first read finishes.
 */
export function useMetricsSummary(open: boolean): { summary: MetricsSummary | null; clear: () => void } {
  const [summary, setSummary] = useState<MetricsSummary | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void readEvents().then((events) => {
      if (live) setSummary(summarize(events, Date.now()));
    });
    return () => {
      live = false;
    };
  }, [open, version]);

  const clear = useCallback(() => {
    void clearEvents().then(() => setVersion((v) => v + 1));
  }, []);

  return { summary, clear };
}
