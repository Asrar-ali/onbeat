import type { AnyGroup } from "./scan";
import type { ScanEntry } from "./scan-context";

/** What a person can press or step into. */
export const ACTIONABLE = 'button, a[href], select, input:not([type="hidden"]), textarea, [role="button"], [role="menuitem"], summary';

const TEXT_ENTRY = 'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"], [type="file"], [type="range"], [type="color"]), textarea, [contenteditable=""], [contenteditable="true"]';

export const isTextEntry = (el: Element | null): boolean => !!el && el.matches(TEXT_ENTRY);

/**
 * Not on the screen right now, or not something that can be pressed. Besides the hidden, inert and aria-hidden attributes,
 * what a stylesheet takes off the screen (display none on it or an ancestor, visibility hidden) is not a target either:
 * a switch must never land on, or select, something nobody can see. Asked each time, since layout changes.
 * (Computed style, not client rects, so a document without layout, as in the unit tests, behaves the same.)
 */
export function isInactive(el: HTMLElement): boolean {
  if (!el.isConnected || el.closest("[hidden], [inert], [aria-hidden='true']") !== null || (el as HTMLButtonElement).disabled === true) return true;
  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  const own = view.getComputedStyle(el).visibility;
  if (own === "hidden" || own === "collapse") return true;
  for (let n: HTMLElement | null = el; n; n = n.parentElement) if (view.getComputedStyle(n).display === "none") return true;
  return false;
}

/** The text a person would read, without icons and badges that are hidden from assistive technology. */
function visibleText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof Element) || node.getAttribute("aria-hidden") === "true") return "";
  return [...node.childNodes].map(visibleText).join(" ");
}

const clean = (t: string) => t.replace(/\s+/g, " ").trim();

/** What it is called: its accessible label, else its text. */
export function labelOf(entry: ScanEntry): string {
  const { el, label } = entry;
  if (label) return label;
  const said = el.getAttribute("data-scan-label");
  if (said) return said;
  // The button that opens the menu is named for the profile ("Lena"); a switch user needs to hear what it does.
  if (entry.group === "top" && el.hasAttribute("aria-expanded") && el.hasAttribute("aria-controls") && !/^more\b/i.test(el.getAttribute("aria-label") ?? "")) return "Menu";
  // A radio or checkbox is named by its label (the wrapping one, else label[for]), and a radio also by its group's legend.
  if (el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox")) {
    const own = el.getAttribute("aria-label") ?? clean(el.labels?.[0] ? visibleText(el.labels[0]) : "");
    const box = el.type === "radio" ? el.closest('fieldset, [role="group"]') : null;
    const legendEl = box?.matches("fieldset") ? box.querySelector("legend") : box?.getAttribute("aria-labelledby") ? document.getElementById(box.getAttribute("aria-labelledby") ?? "") : null;
    const legend = clean(legendEl?.textContent ?? "");
    if (own) return legend && !own.startsWith(legend) ? `${legend}: ${own}` : own;
  }
  const named = el.getAttribute("aria-label") ?? (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : null);
  return (named ?? visibleText(el)).replace(/\s+/g, " ").trim() || "Control";
}

/** Where a control sits among the others of its group: smaller first, else page order. */
export const scanOrderOf = (el: HTMLElement, base = 0): number => {
  const n = Number(el.getAttribute("data-scan-order"));
  return el.hasAttribute("data-scan-order") && Number.isFinite(n) ? n : base;
};

/** The panel (dialog) a control is inside, if any. */
const panelOf = (el: Element): Element | null => el.closest("dialog");

/** One step up, and back to the start after the end, so a slider can be set with one switch. */
function stepRange(el: HTMLInputElement): void {
  const step = Number(el.step) > 0 ? Number(el.step) : 1;
  const max = el.max === "" ? 100 : Number(el.max);
  const min = el.min === "" ? 0 : Number(el.min);
  const next = Number(el.value) + step > max ? min : Number(el.value) + step;
  // The value is set the way a person's drag would, so a controlled input hears about it.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, String(next));
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Presses a control the way a tap would. Text boxes and menus are stepped into instead. */
export function press(el: HTMLElement): void {
  if (el instanceof HTMLInputElement && el.type === "range") stepRange(el);
  else if (isTextEntry(el)) el.focus();
  else if (el instanceof HTMLSelectElement) {
    el.focus();
    try {
      el.showPicker();
    } catch {}
  } else el.click();
}

/**
 * Registers every actionable control inside `root` as a choice in `group`, and keeps that up to date as
 * controls come and go. Controls that something else registered (a Selectable) are left to it.
 */
export function watchRegion(root: HTMLElement, group: AnyGroup, order: number, api: { register: (e: ScanEntry) => () => void; has: (el: HTMLElement) => boolean }): () => void {
  const mine = new Map<HTMLElement, () => void>();
  const sync = () => {
    // The Select / Next / Stop bar is how the switch is used, not something to be scanned.
    // A panel inside the region (the menu's sheet is inside the top bar) is scanned on its own, once it is open:
    // its controls must not also join this group, or they would be taken before the panel can claim them.
    const home = panelOf(root);
    const now = new Set([...root.querySelectorAll<HTMLElement>(ACTIONABLE)].filter((el) => !el.closest("[data-scan-skip]") && panelOf(el) === home));
    for (const [el, dispose] of mine) {
      if (!now.has(el)) {
        dispose();
        mine.delete(el);
      }
    }
    for (const el of now) if (!mine.has(el) && !api.has(el)) mine.set(el, api.register({ el, group, order: scanOrderOf(el, order), part: el.closest("[data-scan-part]")?.getAttribute("data-scan-part") ?? undefined }));
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden", "aria-hidden"] });
  return () => {
    observer.disconnect();
    mine.forEach((dispose) => dispose());
    mine.clear();
  };
}
