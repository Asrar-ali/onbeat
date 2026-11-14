/** The nearest ancestor that can scroll up and down, or null when only the page does. */
function scroller(el: HTMLElement): HTMLElement | null {
  const view = el.ownerDocument.defaultView;
  for (let n = el.parentElement; n && view; n = n.parentElement) {
    const { overflowY } = view.getComputedStyle(n);
    if ((overflowY === "auto" || overflowY === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

const GAP = 8;

/**
 * Brings the lit choice into view and keeps it clear of the fixed Select bar, which scrollIntoView does not
 * know about. Scrolls inside its own scroll area first, then the page, so it never ends under the bar.
 */
export function scrollClearOfBar(el: HTMLElement): void {
  el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  const doc = el.ownerDocument;
  const bar = doc.querySelector<HTMLElement>(".scan-bar");
  const limit = bar ? bar.getBoundingClientRect().top : (doc.defaultView?.innerHeight ?? 0);
  if (!limit) return;
  for (let guard = 0; guard < 3; guard++) {
    const r = el.getBoundingClientRect();
    if (r.height === 0 && r.width === 0) return;
    const over = r.bottom + GAP - limit;
    if (over <= 0) return;
    // Never push the top of a tall choice off the screen to show its bottom.
    const delta = Math.min(over, Math.max(0, r.top - GAP));
    if (delta <= 0) return;
    const box = scroller(el);
    const before = box ? box.scrollTop : (doc.defaultView?.scrollY ?? 0);
    if (box) box.scrollTop += delta;
    else doc.defaultView?.scrollBy?.(0, delta);
    const after = box ? box.scrollTop : (doc.defaultView?.scrollY ?? 0);
    if (after === before) {
      // This area is at its end: the next one out may still move.
      const outer = box?.parentElement ? scroller(box) : null;
      if (!outer) return;
      outer.scrollTop += delta;
    }
  }
}
