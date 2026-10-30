/**
 * The scanner: one highlight steps through groups, then through the choices in the group a person
 * picks. It knows nothing about the page. It works on ids, so it can be tested without a DOM.
 */

/** The groups a control can belong to, in the order they are scanned. */
export const SCAN_GROUPS = ["replies", "floor", "composer", "top", "cards"] as const;
export type ScanGroup = (typeof SCAN_GROUPS)[number];

/** Groups that take over scanning while they exist: the "Did you mean?" question and an open panel. */
export type ModalGroup = "confirm" | "dialog";
export type AnyGroup = ScanGroup | ModalGroup;

export const GROUP_NAMES: Record<AnyGroup, string> = {
  replies: "Replies",
  floor: "Quick lines",
  composer: "Type a reply",
  top: "Menu",
  cards: "Questions",
  confirm: "Did you mean",
  dialog: "Panel",
};

/** A tap this close to a second target could have been meant for either. */
export const AMBIGUOUS_PX = 8;

export interface ScanItem {
  id: string;
  group: AnyGroup;
  /** Within the group, smaller comes first. Equal orders keep the order they are given in. */
  order: number;
}

/** The non-empty groups in scan order, each with its choices in scan order. */
export type ScanLayout = { group: AnyGroup; ids: string[] }[];

/**
 * Items must be given in page order, so that equal `order` values fall back to what is first on the
 * screen. A modal group, when there is one, is the only thing scanned.
 */
export function buildLayout(items: readonly ScanItem[]): ScanLayout {
  const modal = (["confirm", "dialog"] as const).find((g) => items.some((i) => i.group === g));
  const groups: readonly AnyGroup[] = modal ? [modal] : SCAN_GROUPS;
  return groups
    .map((group) => ({
      group,
      ids: items
        .filter((i) => i.group === group)
        .toSorted((a, b) => a.order - b.order)
        .map((i) => i.id),
    }))
    .filter((g) => g.ids.length > 0);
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

export const startPos = (layout: ScanLayout): ScanPos | null => (layout.length ? { level: "group", g: 0 } : null);

/** Keeps a position valid after choices came or went. */
export function clampPos(pos: ScanPos | null, layout: ScanLayout): ScanPos | null {
  if (!layout.length) return null;
  if (!pos) return startPos(layout);
  const g = Math.min(pos.g, layout.length - 1);
  if (pos.level === "group" || g !== pos.g) return { level: "group", g };
  return { level: "item", g, i: Math.min(pos.i, layout[g].ids.length - 1) };
}

export function stepScan(from: ScanPos | null, event: ScanEvent, layout: ScanLayout): ScanStep {
  const pos = clampPos(from, layout);
  if (!pos) return { pos: null, consumed: false };
  if (event === "back") {
    if (pos.level === "item") return { pos: { level: "group", g: pos.g }, consumed: true };
    return { pos, consumed: false };
  }
  if (event === "next") {
    if (pos.level === "group") return { pos: { level: "group", g: (pos.g + 1) % layout.length }, consumed: true };
    return { pos: { level: "item", g: pos.g, i: (pos.i + 1) % layout[pos.g].ids.length }, consumed: true };
  }
  // "select". After a choice is pressed the highlight starts again from the first group.
  const ids = layout[pos.g].ids;
  if (pos.level === "item") return { pos: { level: "group", g: 0 }, activate: ids[pos.i], consumed: true };
  // A group with one choice has nothing to step through.
  if (ids.length === 1) return { pos: { level: "group", g: 0 }, activate: ids[0], consumed: true };
  return { pos: { level: "item", g: pos.g, i: 0 }, consumed: true };
}

/** What the highlight is on, in words, for the "Select" area's status line. */
export function describePos(pos: ScanPos | null, layout: ScanLayout, labelOf: (id: string) => string): string {
  const p = clampPos(pos, layout);
  if (!p) return "";
  const group = layout[p.g];
  return p.level === "group" ? GROUP_NAMES[group.group] : labelOf(group.ids[p.i]);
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
