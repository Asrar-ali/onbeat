"use client";

import { useEffect, useRef } from "react";
import { screenCard } from "../ui";

/** Shown for the moment Ask OnBeat takes to load, so the screen is never blank and focus has somewhere to be. */
export function OpeningAsk() {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <section className={`${screenCard} max-w-3xl`}>
      <p ref={ref} role="status" tabIndex={-1} className="text-caption font-bold">
        Opening Ask OnBeat…
      </p>
    </section>
  );
}
