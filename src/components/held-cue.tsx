import { heldCue } from "@/lib/suggest/guard";

/**
 * A line that mixes a health question with an ordinary one: the health half is never answered for the
 * person, so it is named here. It is plain text, not a reply, so it can't be tapped or spoken.
 */
export function HeldCue({ line }: { line: string }) {
  const cue = heldCue(line);
  if (!cue) return null;
  return (
    <p data-testid="held-cue" className="text-body font-bold break-words">
      {cue}
    </p>
  );
}
