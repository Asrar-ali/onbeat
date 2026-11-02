import { Info, X } from "@phosphor-icons/react";
import { Selectable } from "@/harness/input/selectable";
import type { Handoff } from "@/harness/agent/types";
import { HANDOFF_OPEN } from "./handoff";
import { secondaryButton } from "../ui";

/**
 * Under the top bar when something the person approved is ready but their app could not be opened without
 * a tap. Its buttons are in the "cards" group, so a switch reaches them first, like a question waiting.
 */
export function HandoffBanner({ handoff, onOpen, onDismiss }: { handoff: Handoff; onOpen: () => void; onDismiss: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-control border-2 border-ink bg-surface py-2 pr-2 pl-4 text-body shadow-lift">
      <Info aria-hidden="true" size={20} className="shrink-0 text-muted" />
      <p className="min-w-0 flex-1 py-1 font-bold [overflow-wrap:anywhere]">Your message is ready.</p>
      <Selectable group="cards" order={0} className={secondaryButton} onSelect={onOpen}>
        {HANDOFF_OPEN[handoff.kind]}
      </Selectable>
      <Selectable group="cards" order={1} aria-label="Dismiss" onSelect={onDismiss} className="grid size-12 shrink-0 place-items-center rounded-full hover:bg-ground">
        <X aria-hidden="true" size={20} weight="bold" />
      </Selectable>
    </div>
  );
}
