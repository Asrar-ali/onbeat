"use client";

import { ArrowDown } from "@phosphor-icons/react";
import { useEffect, useRef, type ReactNode } from "react";
import { useWatchLayoutShift } from "@/harness/input/layout-shift";

/**
 * The card at the bottom of the conversation: replies, then the type row. Docked to the bottom edge below 1024 px;
 * from 1024 px it is the right-hand column beside the thread (40% of the width, at most 520 px), and so it is on a phone on its side (`html[data-side]`, set by the screen).
 * On a tablet in portrait it keeps to a readable 40rem, centred.
 * Below 1024 px it takes what it needs up to 72% of the height (and never less than half of it, or 17rem) and scrolls inside itself, with the type row kept at its bottom edge (see `TrayComposer`);
 * the thread above gives way first, so at least the first reply and Speak are always on screen (UX2-F1).
 * Whatever gets focus inside is scrolled clear of the type row (`--composer-h`, measured below, is the scroll padding): WCAG 2.4.11.
 * While the first reply is cut off by the type row, the type row shows a "More replies" cue.
 */
/** Script-driven scrolling is not covered by the stylesheet's reduced-motion rule, so it asks itself. */
const scrollBehavior = (): ScrollBehavior => (typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

export function Tray({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Replies arriving or the tray changing shape move the buttons: a tap just after is not second-guessed (see "Did you mean?").
  useWatchLayoutShift(box);
  // The type row sits over the bottom of the scrolled content; a focused reply or phrase must stop above it, not under it.
  useEffect(() => {
    const tray = box.current;
    const composer = tray?.querySelector<HTMLElement>("[data-tray-composer]");
    if (!tray || !composer) return;
    const measure = () => {
      tray.style.setProperty("--composer-h", `${composer.offsetHeight}px`);
      // Large text on a phone or tablet: the page scrolls as one (globals.css). The type row stays pinned to the bottom edge only while it leaves most of the screen free; a taller one (200% text on a small phone) scrolls with the page so nothing is covered.
      const root = document.documentElement;
      root.style.setProperty("--composer-h", `${composer.offsetHeight}px`);
      let pin = composer.offsetHeight <= window.innerHeight * 0.6;
      // With the Select bar on, the first screen (nothing scrolled) must not show a control or a notice cut in half by the pinned row: if the row would cut one, it stays in its place until the page is scrolled, and pins from then on.
      if (pin && window.scrollY === 0 && root.hasAttribute("data-scan-bar")) {
        const barH = document.querySelector(".scan-bar")?.getBoundingClientRect().height ?? 0;
        const line = window.innerHeight - barH - composer.offsetHeight;
        const cuts = Array.from(document.querySelectorAll<HTMLElement>("button, a[href], p, [role='status']")).some((el) => {
          if (composer.contains(el) || el.closest("#replies ol, .tray-extras, [hidden], .scan-bar, .sr-only")) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.top >= 0 && r.top < line - 2 && r.bottom > line + 2;
        });
        if (cuts) pin = false;
      }
      root.toggleAttribute("data-composer-pin", pin);
      // The cue is for when the first reply does not fit above the type row (a short screen, large text): it says there is more, and goes to it.
      const first = tray.querySelector<HTMLElement>("#replies ol button");
      // Not when the page scrolls as one (large text, globals.css): the tray does not scroll then, so there is nothing to bring the reply up to, and the cue would only lie over the quick reactions.
      const scrolls = !(root.hasAttribute("data-cramped") || root.hasAttribute("data-scan-bar")) || getComputedStyle(tray).overflowY !== "visible";
      const cut = scrolls && first !== null && first.getBoundingClientRect().bottom > composer.getBoundingClientRect().top + 1;
      // Not a marker on the tray itself: the cue light used to shrink its label when this was set, which let the quick reactions fit on its row, which moved the first reply, which cleared the marker, and so on without end.
      // The hidden attribute, not just a style: while it is not needed it is not a button at all (a switch's scan skips it).
      const cue = tray.querySelector<HTMLElement>("[data-more-replies]");
      if (cue) cue.hidden = !cut;
    };
    measure();
    tray.addEventListener("scroll", measure, { passive: true });
    // On a short screen the keyboard leaves one row for replies (globals.css): typing starts with the tray at its top, so that row is the replies and not whatever the browser scrolled to.
    let later = 0;
    const toTop = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLElement) || e.target.id !== "composer" || typeof window.matchMedia !== "function" || !window.matchMedia("(width < 64rem) and (height < 30rem)").matches) return;
      window.clearTimeout(later);
      later = window.setTimeout(() => {
        tray.scrollTop = 0;
      }, 60);
    };
    tray.addEventListener("focusin", toTop);
    const undo = () => {
      window.clearTimeout(later);
      tray.removeEventListener("scroll", measure);
      tray.removeEventListener("focusin", toTop);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
      document.documentElement.removeAttribute("data-composer-pin");
      document.documentElement.style.removeProperty("--composer-h");
    };
    if (typeof ResizeObserver === "undefined") return undo;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    const watch = new ResizeObserver(measure);
    watch.observe(composer);
    watch.observe(tray);
    // Replies coming and going change the content, not the box: watch the list too.
    for (const child of Array.from(tray.children)) watch.observe(child);
    return () => {
      undo();
      watch.disconnect();
    };
  }, []);
  return (
    <div
      ref={box}
      className="tray group/tray flex shrink-0 flex-col lg:max-h-full lg:w-2/5 lg:max-w-[32.5rem] lg:self-start lg:overflow-y-auto gap-3 [html[data-side]_&]:mx-0 [html[data-side]_&]:max-h-none [html[data-side]_&]:min-h-0 [html[data-side]_&]:w-1/2 [html[data-side]_&]:shrink-0 [html[data-side]_&]:self-stretch [html[data-side]_&]:rounded-card [html[data-side]_&]:border [html[data-side]_&]:pb-0 sm:max-lg:[html:not([data-side])_&]:mx-auto sm:max-lg:[html:not([data-side])_&]:w-full sm:max-lg:[html:not([data-side])_&]:max-w-[40rem] sm:max-lg:[html:not([data-side])_&]:border-x max-sm:[html[data-tight]_&]:gap-2 rounded-card border border-edge bg-surface p-3 shadow-tray sm:p-4 max-lg:-mx-4 max-lg:rounded-t-sheet max-lg:rounded-b-none max-lg:border-x-0 max-lg:border-b-0 max-lg:pb-0 max-lg:[html[data-large-text]_&]:pt-1 max-lg:max-h-[72dvh] max-lg:min-h-[min(17rem,50dvh)] max-lg:[html[data-tight]_&]:min-h-[min(15rem,45dvh)] sm:max-lg:[html[data-tight]_&]:max-h-[48dvh] max-lg:[html[data-large-text]_&]:min-h-0 max-lg:shrink max-lg:overflow-y-auto max-lg:scroll-pb-[calc(var(--composer-h,6rem)+0.75rem)] short:max-h-[72dvh] short:min-h-[min(17rem,50dvh)] short:shrink short:overflow-y-auto lg:scroll-pb-[calc(var(--composer-h,0px)+0.75rem)]"
    >
      {children}
    </div>
  );
}

/** The type row, kept at the bottom edge of a tray that scrolls, so Speak is never below the fold (UX-18). */
// Everything in the type row is always on screen (it is pinned), so focusing it never scrolls the tray: its own scroll margin cancels the tray's scroll padding.
export function TrayComposer({ children }: { children: ReactNode }) {
  return (
    <div data-tray-composer className="**:scroll-mb-[calc(-1*(var(--composer-h,0px)+0.75rem))] sticky bottom-0 z-10 -mx-3 flex flex-col gap-3 max-sm:[html[data-tight]_&]:gap-2 bg-surface px-3 pb-1 max-lg:pb-[calc(env(safe-area-inset-bottom)+12px)] sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:p-0">
      {/* A soft edge, so a reply or phrase that runs under the type row fades out instead of being cut off mid-line; and a way to the rest. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-5 h-5 bg-gradient-to-t from-surface to-transparent lg:hidden" />
      <button
        type="button"
        data-more-replies
        hidden
        onClick={(e) => {
          const tray = e.currentTarget.closest<HTMLElement>(".tray");
          // Brings the first reply to the top of what shows above the type row; the replies after it are a scroll further.
          tray?.querySelector<HTMLElement>("#replies ol button")?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
        }}
        // Pixel sizes on purpose: the cue sits over the strip above the type row, which does not grow with the text size, so a size in rem would grow out of the tray at large text (conversation-fit.spec at 200%).
        className="absolute -top-[52px] right-3 flex h-[44px] items-center gap-2 rounded-full border-2 border-ground bg-ink px-4 text-note font-bold text-ground shadow-lift lg:hidden"
      >
        <ArrowDown aria-hidden="true" size={18} weight="bold" />
        More replies
      </button>
      {children}
    </div>
  );
}
