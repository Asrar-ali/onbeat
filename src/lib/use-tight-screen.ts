import { useLayoutEffect, useSyncExternalStore } from "react";

/** A screen is tight when it is shorter than this many rem (700 px at the usual 16 px text). */
export const TIGHT_REM = 43.75;

/** Root text this big (in px, 1.375 times the usual 16) is "large text": the top bar and the type row give up some of their words and rows. */
export const LARGE_TEXT_PX = 22;
/** Large text on a window shorter than this many rem: the page scrolls as one (`data-cramped`). */
export const CRAMPED_REM = 36;
/** From this root size (1.75 times the usual, so 200%) the type row stacks: the box and Speak each take a full row. */
export const XLARGE_TEXT_PX = 28;

/**
 * Marks `<html data-tight>` (and, from 22 px root text, `data-large-text`) while the window is short for the size of its text, so layout can give the replies the room.
 * A media query in `rem` cannot do this: it counts in the browser's own default text size, not one set on the page,
 * and larger text (150%, 200%) is what makes a 844 px phone as short as a 560 px one. The marker is measured instead:
 * the window's height against the root text size, redone when either changes (a 1rem probe is watched for the text size).
 */
export function useTightScreen(): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1rem;visibility:hidden;pointer-events:none";
    document.body.append(probe);
    const update = () => {
      const rem = parseFloat(getComputedStyle(root).fontSize) || 16;
      const height = window.visualViewport?.height ?? window.innerHeight;
      root.toggleAttribute("data-tight", height < TIGHT_REM * rem);
      root.toggleAttribute("data-large-text", rem > LARGE_TEXT_PX);
      root.toggleAttribute("data-xlarge-text", rem > XLARGE_TEXT_PX);
      // Cramped: large text on a screen shorter than 36 of its rems (200% on a phone, 150% on a small one). Parts squeezed into the window would be cut or overlap, so the page scrolls as one (globals.css). The layout height, not the visual one: a keyboard opening must not change the layout.
      root.toggleAttribute("data-cramped", rem > LARGE_TEXT_PX && window.innerHeight < CRAMPED_REM * rem);
    };
    update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    watch?.observe(probe);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      watch?.disconnect();
      probe.remove();
      root.removeAttribute("data-tight");
      root.removeAttribute("data-large-text");
      root.removeAttribute("data-xlarge-text");
      root.removeAttribute("data-cramped");
    };
  }, []);
}

/** Whether `<html data-tight>` is set now (see `useTightScreen`), for text that has to be shorter on a tight screen. */
export function useIsTight(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const watch = new MutationObserver(onChange);
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tight"] });
      return () => watch.disconnect();
    },
    () => document.documentElement.hasAttribute("data-tight"),
    () => false,
  );
}
