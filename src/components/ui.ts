/**
 * Class strings shared by the profile screens, matching the conversation screen's controls.
 *
 * Shape rule: a command is a rounded rectangle (these), a quick spoken phrase is a pill, an icon alone is a circle.
 * Height rule: 48 px by default, 56 px (`*Large`) for the one main action of a screen, 64 px for stacked list choices.
 * Edge rule: anything a person taps has `border-edge-strong` (3:1); `border-edge` is for dividers only.
 */

/** A disabled control reads as off (dashed, flat, muted), not as a dimmed live one. */
const disabled =
  "disabled:cursor-not-allowed disabled:border-dashed disabled:border-edge-strong disabled:bg-edge-strong/20 disabled:text-muted disabled:shadow-none";

export const primaryButton = `press min-h-12 rounded-control border-2 border-ink bg-ink px-5 text-body font-bold text-ground shadow-lift ${disabled}`;
export const primaryButtonLarge = `press min-h-14 rounded-control border-2 border-ink bg-ink px-5 text-body font-bold text-ground shadow-lift ${disabled}`;
export const secondaryButton = `press min-h-12 rounded-control border-2 border-edge-strong bg-raised px-5 text-body font-bold shadow-lift hover:border-ink ${disabled}`;
export const secondaryButtonLarge = `press min-h-14 rounded-control border-2 border-edge-strong bg-raised px-5 text-body font-bold shadow-lift hover:border-ink ${disabled}`;
/** Confirms something that can't be undone (Delete, Erase). Red fill, so it never looks like Save. */
export const dangerButton = `press min-h-12 rounded-control border-2 border-danger bg-danger px-5 text-body font-bold text-on-danger shadow-lift ${disabled}`;
/** Starts a destructive action that a confirm step follows (e.g. "Delete this profile"). Red outline and text. */
export const dangerQuietButton = `press min-h-12 rounded-control border-2 border-danger bg-raised px-5 text-body font-bold text-danger ${disabled}`;
export const linkButton = "min-h-12 self-start text-body font-bold underline underline-offset-4";
/** A link inside a line of text: the text stays 18 px, the tap area reaches 44 px without moving the lines. */
export const inlineLinkTarget = "inline-block py-2.5 -my-2.5 text-note font-bold underline underline-offset-4";
/** A form field's label: 18 px, so it is never the weakest thing in the form. */
export const fieldLabel = "text-note font-bold";
/** A group's legend (a set of radios or checkboxes): as big as its options. */
export const groupLabel = "text-body font-bold";
const field = "w-full rounded-control border-2 border-edge-strong bg-raised px-4 text-body text-ink placeholder:text-muted aria-invalid:border-danger";
export const textField = `min-h-12 ${field}`;
export const textArea = `min-h-28 py-3 ${field}`;
export const hint = "text-note text-muted";
/** The lifted card each non-conversation screen sits on. Edge to edge on phones, so narrow screens keep their width. */
export const screenCard =
  "mx-auto w-full rounded-card border border-edge bg-surface p-5 shadow-tray max-sm:-mx-4 max-sm:w-auto max-sm:rounded-none max-sm:border-x-0 max-sm:px-4 sm:p-8";

/** A low-key action that shouldn't compete with the replies, such as New conversation. */
export const quietButton = `press min-h-12 rounded-control border-2 border-edge-strong bg-raised px-4 text-label font-bold hover:border-ink ${disabled}`;
