"use client";

import { Stop } from "@phosphor-icons/react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable } from "@/harness/input/selectable";

/**
 * Always in the top bar while OnBeat is talking or working: stops the voice, ends the run and drops
 * anything waiting for a yes. Shown only when there is something to stop. A switch reaches it first.
 */
export function StopButton({ active, onStop }: { active: boolean; onStop: () => void }) {
  const { adaptation } = useCapacity();
  if (!active) return null;
  return (
    <Selectable
      group="top"
      order={0}
      priority="stop"
      data-scan-priority="stop"
      onSelect={onStop}
      style={{ minHeight: Math.max(48, adaptation.targetPx), minWidth: Math.max(48, adaptation.targetPx) }}
      className="flex items-center gap-2 rounded-control border-2 border-ink bg-ink px-5 text-body font-bold text-ground shadow-lift transition-[transform] duration-150 active:translate-y-px"
    >
      <Stop aria-hidden="true" size={22} weight="fill" className="shrink-0" />
      Stop
    </Selectable>
  );
}
