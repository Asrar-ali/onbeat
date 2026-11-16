import type { Reaction } from "@/lib/language-packs/types";
import { chip, reactionGap } from "./chip";

/**
 * `reserve`: keep the row's height while there are no reactions, so what's below doesn't move.
 * The chips wrap onto a row of their own when the cue light's row is full, and are never under 44 px tall.
 */
export function ReactionBar({ reactions, onReact, reserve = false }: { reactions: Reaction[]; onReact: (text: string) => void; reserve?: boolean }) {
  if (reactions.length === 0) return reserve ? <div aria-hidden="true" className="tray-extras min-h-11 sm:min-h-12" /> : null;
  return (
    <div role="group" aria-labelledby="reactions-label" className={`tray-extras flex flex-wrap items-center ${reactionGap}`}>
      <span id="reactions-label" className="sr-only">
        Quick reactions
      </span>
      {reactions.map((r, i) => (
        <button key={r.id} type="button" aria-keyshortcuts={`Alt+${i + 1}`} onClick={() => onReact(r.text)} className={chip}>
          {r.text}
        </button>
      ))}
    </div>
  );
}
