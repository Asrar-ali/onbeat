/**
 * The scanner: one highlight steps through groups, then through the choices in the group a person
 * picks. It knows nothing about the page. It works on ids, so it can be tested without a DOM.
 */

/**
 * The groups a control can belong to, in the order they are scanned. What a person says comes first
 * (replies, floor lines, a full screen such as Notes, the type row), then the menu. "emergency" is last: it speaks the moment it is
 * pressed, so it is never one step from the start. (While something speaks, Stop goes first: see buildLayout.)
 */
export const SCAN_GROUPS = ["replies", "floor", "screen", "composer", "predict", "top", "emergency", "cards"] as const;
export type ScanGroup = (typeof SCAN_GROUPS)[number];

/** Groups that take over scanning while they exist: the "Did you mean?" question and an open panel. */
export type ModalGroup = "confirm" | "dialog" | "menu";
/** "stop" is made on the fly: the stop controls and any waiting cards, scanned first (see buildLayout). */
export type AnyGroup = ScanGroup | ModalGroup | "stop";

export const GROUP_NAMES: Record<AnyGroup, string> = {
  replies: "Replies",
  emergency: "Emergency",
  floor: "Quick phrases",
  screen: "This screen",
  composer: "Words",
  predict: "Word suggestions",
  top: "Menu",
  cards: "Questions",
  confirm: "Did you mean",
  dialog: "Panel",
  menu: "Menu open",
  stop: "Stop",
};

/**
 * The last choice of every group with more than one choice. Choosing it leaves the group, speaks nothing and
 * presses nothing: a switch user who stepped into the wrong group is never stuck inside it.
 */
export const BACK_ID = "scan:back";
export const BACK_LABEL = "Back";
/** What leaves a text box the switch went into is called. */
export const DONE_TYPING = "Done typing";

/** A tap this close to a second target could have been meant for either. */
export const AMBIGUOUS_PX = 8;

export interface ScanItem {
  id: string;
  group: AnyGroup;
  /** Within the group, smaller comes first. Equal orders keep the order they are given in. */
  order: number;
  /** "stop": a control that ends something running (speech, an action). It is always reachable first. */
  priority?: "stop";
  /** A named part of the group (a word category): the part's choices are scanned as a group of their own, right after the group's other choices. */
  part?: string;
}

/** The non-empty groups in scan order, each with its choices in scan order. `part` names a part of a group (see ScanItem). */
export type ScanLayout = { group: AnyGroup; ids: string[]; part?: string }[];

/** The groups that go first while they exist: Stop, and cards waiting for an answer. */
export const isUrgent = (group: AnyGroup | undefined): boolean => group === "stop" || group === "cards";

/**
 * Items must be given in page order, so that equal `order` values fall back to what is first on the
 * screen. A modal group, when there is one, is the only thing scanned. Otherwise, while anything is
 * speaking or running (a control with priority "stop") or a card is waiting, those controls are the
 * first group, Stop first in it: a person is never more than one step from stopping.
 */
export function buildLayout(items: readonly ScanItem[]): ScanLayout {
  const byOrder = (list: readonly ScanItem[]) => list.toSorted((a, b) => a.order - b.order).map((i) => i.id);
  const modal = (["confirm", "dialog", "menu"] as const).find((g) => items.some((i) => i.group === g));
  if (modal) return [{ group: modal, ids: byOrder(items.filter((i) => i.group === modal)) }];

  const stops = items.filter((i) => i.priority === "stop");
  const cards = items.filter((i) => i.group === "cards" && i.priority !== "stop");
  const urgent = new Set([...stops, ...cards].map((i) => i.id));
  const first: ScanLayout = urgent.size ? [{ group: stops.length ? "stop" : "cards", ids: [...byOrder(stops), ...byOrder(cards)] }] : [];
  const rest: ScanLayout = SCAN_GROUPS.flatMap((group) => {
    const mine = items.filter((i) => i.group === group && !urgent.has(i.id));
    const parts = [...new Set(mine.flatMap((i) => (i.part ? [i.part] : [])))];
    // The choices with no part first, then each part in the order it first appears on the screen.
    return [{ group, ids: byOrder(mine.filter((i) => !i.part)) } as ScanLayout[number], ...parts.map((part) => ({ group, part, ids: byOrder(mine.filter((i) => i.part === part)) }))];
  }).filter((g) => g.ids.length > 0);
  // A group of one is pressed by its first select, so it cannot trap anyone; every other group ends with Back.
  return [...first, ...rest].map((g) => (g.ids.length > 1 ? { ...g, ids: [...g.ids, BACK_ID] } : g));
}

/** Where the highlight is: on a whole group, or on one choice inside it. */
export type ScanPos = { level: "group"; g: number } | { level: "item"; g: number; i: number };

export type ScanEvent = "next" | "select" | "back";

export interface ScanStep {
  pos: ScanPos | null;
  /** The choice to press. */
  activate?: string;
  /** False when there was nothing to back out of, so the key can do its usual job. */
  consumed: boolean;
}

/**
 * A panel or a question is the only thing scanned, so there is no group to choose first: the highlight
 * starts on its first control.
 */
export const isModalLayout = (layout: ScanLayout): boolean => layout.length === 1 && (layout[0].group === "dialog" || layout[0].group === "confirm" || layout[0].group === "menu");

export const startPos = (layout: ScanLayout): ScanPos | null => {
  if (!layout.length) return null;
  return isModalLayout(layout) ? { level: "item", g: 0, i: 0 } : { level: "group", g: 0 };
};

/** Keeps a position valid after choices came or went. */
export function clampPos(pos: ScanPos | null, layout: ScanLayout): ScanPos | null {
  if (!layout.length) return null;
  if (!pos) return startPos(layout);
  if (isModalLayout(layout)) return { level: "item", g: 0, i: pos.level === "item" && pos.g === 0 ? Math.min(pos.i, layout[0].ids.length - 1) : 0 };
  const g = Math.min(pos.g, layout.length - 1);
  if (pos.level === "group" || g !== pos.g) return { level: "group", g };
  return { level: "item", g, i: Math.min(pos.i, layout[g].ids.length - 1) };
}

export function stepScan(from: ScanPos | null, event: ScanEvent, layout: ScanLayout): ScanStep {
  const pos = clampPos(from, layout);
  if (!pos) return { pos: null, consumed: false };
  if (event === "back") {
    // Nothing to back out of in a panel: Escape closes it instead.
    if (pos.level === "item" && !isModalLayout(layout)) return { pos: { level: "group", g: pos.g }, consumed: true };
    return { pos, consumed: false };
  }
  if (event === "next") {
    if (pos.level === "group") return { pos: { level: "group", g: (pos.g + 1) % layout.length }, consumed: true };
    return { pos: { level: "item", g: pos.g, i: (pos.i + 1) % layout[pos.g].ids.length }, consumed: true };
  }
  // "select". After a choice is pressed the highlight starts again from the first group.
  const ids = layout[pos.g].ids;
  if (pos.level === "item" && ids[pos.i] === BACK_ID) return { pos: { level: "group", g: pos.g }, consumed: true };
  if (pos.level === "item") return { pos: startPos(layout), activate: ids[pos.i], consumed: true };
  // A group with one choice has nothing to step through.
  if (ids.length === 1) return { pos: startPos(layout), activate: ids[0], consumed: true };
  return { pos: { level: "item", g: pos.g, i: 0 }, consumed: true };
}

/** What the highlight is on, in words, for the "Select" area's status line. */
export function describePos(pos: ScanPos | null, layout: ScanLayout, labelOf: (id: string) => string): string {
  const p = clampPos(pos, layout);
  if (!p) return "";
  const group = layout[p.g];
  if (p.level === "item") return group.group === "menu" ? `Menu open. ${labelOf(group.ids[p.i])}` : labelOf(group.ids[p.i]);
  // The top bar is named by what is in it, so a person hears what they would be going into.
  if (group.group === "top") {
    const names = group.ids.filter((id) => id !== BACK_ID).map(labelOf);
    return `Top bar: ${names.slice(0, 2).join(", ")}${names.length > 2 ? `, and ${names.length - 2} more` : ""}`;
  }
  // Leaving a text box is called by its own name, not "Stop".
  if (group.group === "stop" && group.ids.length === 1 && labelOf(group.ids[0]) === DONE_TYPING) return DONE_TYPING;
  return group.part ?? GROUP_NAMES[group.group];
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far a point is from a box: 0 inside it. */
export function distanceToBox(x: number, y: number, b: Box): number {
  const dx = Math.max(b.left - x, 0, x - b.right);
  const dy = Math.max(b.top - y, 0, y - b.bottom);
  return Math.hypot(dx, dy);
}

/** The other targets a tap at (x, y) could have been meant for: those within `within` px of it, nearest first. */
export function nearTargets(x: number, y: number, tappedId: string, targets: { id: string; box: Box }[], within = AMBIGUOUS_PX): string[] {
  return targets
    .filter((t) => t.id !== tappedId)
    .map((t) => ({ id: t.id, d: distanceToBox(x, y, t.box) }))
    .filter((t) => t.d <= within)
    .toSorted((a, b) => a.d - b.d)
    .map((t) => t.id);
}
