import type { AnyGroup } from "./scan";
import type { ScanEntry } from "./scan-context";

/** What a person can press or step into. */
export const ACTIONABLE = 'button, a[href], select, input:not([type="hidden"]), textarea, [role="button"], [role="menuitem"], summary';

const TEXT_ENTRY = 'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"], [type="file"], [type="range"], [type="color"]), textarea, [contenteditable=""], [contenteditable="true"]';

export const isTextEntry = (el: Element | null): boolean => !!el && el.matches(TEXT_ENTRY);

/** Not on the screen right now, or not something that can be pressed. */
export function isInactive(el: HTMLElement): boolean {
  return !el.isConnected || el.closest("[hidden], [inert], [aria-hidden='true']") !== null || (el as HTMLButtonElement).disabled === true;
}

/** The text a person would read, without icons and badges that are hidden from assistive technology. */
function visibleText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof Element) || node.getAttribute("aria-hidden") === "true") return "";
  return [...node.childNodes].map(visibleText).join(" ");
}

/** What it is called: its accessible label, else its text. */
export function labelOf(entry: ScanEntry): string {
  const { el, label } = entry;
  if (label) return label;
  const named = el.getAttribute("aria-label") ?? (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : null);
  return (named ?? visibleText(el)).replace(/\s+/g, " ").trim() || "Control";
}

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
    const now = new Set([...root.querySelectorAll<HTMLElement>(ACTIONABLE)].filter((el) => !el.closest("[data-scan-skip]")));
    for (const [el, dispose] of mine) {
      if (!now.has(el)) {
        dispose();
        mine.delete(el);
      }
    }
    for (const el of now) if (!mine.has(el) && !api.has(el)) mine.set(el, api.register({ el, group, order }));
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
