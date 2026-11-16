/**
 * One look for the quick things you say with a tap (reactions, "Say right away" lines, your phrases): a pill with the strong
 * edge (3:1 against the tray, so its shape can be seen), at least 44 px tall (48 from 640 px), the same text size and the same gap.
 * Commands (They said, Words, Back) are rounded rectangles; icons alone are circles.
 */
export const chip =
  "min-h-11 sm:min-h-12 rounded-full border-2 border-edge-strong bg-raised px-3.5 sm:px-4 text-label sm:text-note font-semibold text-ink shadow-lift transition-[border-color] duration-150 hover:border-ink active:translate-y-px [html[data-side]_&]:min-h-11 [html[data-side]_&]:px-3 [html[data-side]_&]:text-label";
/** The gap between chips, in a row and between rows. */
export const chipGap = "gap-2.5 sm:gap-3";
/** Reactions share the cue light's row on a phone, so they keep the closer 8 px gap there (still clear of the 44 px targets). */
export const reactionGap = "gap-2 sm:gap-3";
