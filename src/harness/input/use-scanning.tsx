"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { getServerSettings, getSettings, subscribeSettings } from "@/lib/settings";
import { useCapacity } from "@/harness/ability/capacity-context";
import { useDwell } from "./dwell";
import { layoutIsSettling } from "./layout-shift";
import { scrollClearOfBar } from "./scroll-clear";
import { isInactive, isTextEntry, labelOf, press, watchRegion } from "./regions";
import { BACK_ID, BACK_LABEL, DONE_TYPING, buildLayout, clampPos, describePos, isModalLayout, isUrgent, nearTargets, startPos, stepScan, type ScanEvent, type ScanLayout, type ScanPos } from "./scan";
import { ScanContext, ScanHoldContext, type ScanApi, type ScanEntry } from "./scan-context";
import { Selectable } from "./selectable";
import { SoundNotices } from "./sound-notices";

interface Scan {
  pos: ScanPos | null;
  layout: ScanLayout;
  /** What each choice in the layout is called, for the status line. */
  labels: Record<string, string>;
  /** Something is speaking or running, so there is a Stop to reach. */
  stop: boolean;
}

/** Emergency has been pressed once and waits for the second press: which control, by which way, in which scan mode. */
interface Armed {
  id: string;
  by: "scan" | "dwell";
  mode: "auto" | "step";
  /** What the bar says while it waits. */
  text: string;
  /** How long it waits for the second press. */
  ms: number;
}

const NONE: Scan = { pos: null, layout: [], labels: {}, stop: false };
/** In auto scan, Emergency needs a second press this soon after the first. */
export const EMERGENCY_ARM_MS = 3000;
/** A control marked data-scan-confirm (Call 911) waits this long for its second press, in any scan mode. */
export const CONFIRM_ARM_MS = 4000;
const CALL_HELP = "Press again to call for help";
/** After the choice under the highlight changed by itself, a select is ignored for this long: the person pressed for what they saw before. */
export const CHANGED_UNDER_MS = 700;
/** Holding the on-screen Select this long closes an open panel. */
export const LONG_SELECT_MS = 1500;
/** The words a control marked data-scan-confirm asks with. */
const confirmOf = (el: HTMLElement): string | null => el.getAttribute("data-scan-confirm");
/** The button that opens a menu: it says it controls a panel that is marked as a scannable menu. */
const isMenuToggle = (el: Element | null): el is HTMLElement => !!el && el.hasAttribute("data-scan-menu-button") && el.hasAttribute("aria-expanded");
/** Keys that edit or move in a text box. */
const EDITING_KEYS = new Set(["Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", "Enter", "Unidentified", "Process", "Dead", "Clear", "Insert"]);
/** A key that types or edits text, including one from an input method. */
const typesText = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229 || e.key.length === 1 || EDITING_KEYS.has(e.key);
/** A control that arrow keys belong to: a text box, a list, a slider, a group of radio buttons, a tab list. */
const usesArrows = (t: EventTarget | null): boolean =>
  t instanceof Element && (isTextEntry(t) || t.matches('select, input[type="range"], input[type="radio"], [role="slider"], [role="radio"], [role="tab"], [role="listbox"], [role="menuitem"], [role="spinbutton"], [role="combobox"]'));
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"]);

let nextId = 0;
const ids = new WeakMap<HTMLElement, string>();
const idOf = (el: HTMLElement) => {
  let id = ids.get(el);
  if (!id) ids.set(el, (id = `scan-${++nextId}`));
  return id;
};

const sameScan = (a: Scan, b: Scan) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Everything a person can press on the screen registers here. Depending on their ability profile it
 * then steps a highlight through them for a switch, presses what the pointer holds still on, and asks
 * "Did you mean …?" when a tap was close to two controls. For full capacity with touch it does
 * nothing at all.
 */
export function ScanProvider({ children }: { children: ReactNode }) {
  const { adaptation } = useCapacity();
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getServerSettings);
  const { scanning, dwell, confirmAmbiguous, targetPx } = adaptation;

  const entries = useRef(new Map<HTMLElement, ScanEntry>());
  /** The button that opened the menu being scanned, so the scan goes back to it when the menu closes. */
  const menuOpener = useRef<HTMLElement | null>(null);
  const [scan, setScan] = useState<Scan>(NONE);
  const latest = useRef<Scan>(NONE);
  const scanningRef = useRef(scanning);
  /** The panel that is open, if any: the switch bar goes inside it, as the page behind is inert. */
  const [dialog, setDialog] = useState<HTMLElement | null>(null);
  /** Auto scan: Emergency has been pressed once and waits for the second press. */
  const held = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const heldClosed = useRef(false);
  const [armed, setArmed] = useState<Armed | null>(null);
  const armedRef = useRef<Armed | null>(null);
  const arm = useCallback((next: Armed | null) => {
    armedRef.current = next;
    setArmed(next);
  }, []);
  useEffect(() => () => clearTimeout(held.current), []);
  const modeRef = useRef<"auto" | "step">("auto");
  const [question, setQuestion] = useState<{ el: HTMLElement; label: string }[] | null>(null);

  /**
   * The text box the person went into on purpose (by choosing it, or by touching it). Only there do keys
   * type; a box the screen focused by itself, such as the reply box after a turn, must not swallow a switch.
   */
  const entered = useRef<Element | null>(null);
  /** The box was entered by choosing it with the switch: keys keep scanning, and "Done typing" leads the cycle. */
  const scanEntered = useRef(false);
  const [typingByScan, setTypingByScan] = useState(false);
  const [doneEl, setDoneEl] = useState<HTMLButtonElement | null>(null);
  const doneRef = useRef<HTMLButtonElement | null>(null);
  /** When the last select counted: selects that come sooner are one press (a switch that bounces, a shaking hand). */
  const lastSelect = useRef(0);
  /** When the choice under the highlight last changed without the person moving it. */
  const changedAt = useRef(0);
  const settingsRef = useRef(settings);
  const choose = useCallback((el: HTMLElement) => {
    if (isTextEntry(el)) entered.current = el;
    press(el);
  }, []);

  const commit = useCallback((next: Scan | ((prev: Scan) => Scan)) => {
    const value = typeof next === "function" ? next(latest.current) : next;
    if (sameScan(value, latest.current)) return;
    latest.current = value;
    setScan(value);
  }, []);

  /** The controls that can be chosen right now, in page order. */
  const live = useCallback(() => {
    return [...entries.current.values()]
      .filter((e) => !isInactive(e.el))
      .toSorted((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  }, []);

  const layoutNow = useCallback(() => {
    const list = live();
    // Every control inside the open panel is the panel's, however it was registered (a Selectable keeps its own group otherwise).
    const panel = [...document.querySelectorAll("dialog[open]")].at(-1) ?? null;
    // An open menu (a popover that is not a dialog) is scanned on its own too, and its button is where the scan returns to.
    const menu = panel ? null : ([...document.querySelectorAll<HTMLElement>("[data-scan-menu]")].filter((m) => m.isConnected && !m.closest("[hidden], [inert]")).at(-1) ?? null);
    if (menu) menuOpener.current = list.find((e) => menu.id && e.el.getAttribute("aria-controls") === menu.id)?.el ?? menuOpener.current;
    const groupOf = (e: ScanEntry) => (panel && e.group !== "confirm" && panel.contains(e.el) ? "dialog" : menu && e.group !== "confirm" && menu.contains(e.el) ? "menu" : e.group);
    return {
      layout: buildLayout(list.map((e) => ({ id: idOf(e.el), group: groupOf(e), order: e.order, priority: e.priority, part: groupOf(e) === e.group ? e.part : undefined }))),
      stop: list.some((e) => e.priority === "stop" && e.el !== doneRef.current),
      byId: new Map(list.map((e) => [idOf(e.el), e])),
      labels: { [BACK_ID]: BACK_LABEL, ...Object.fromEntries(list.map((e) => [idOf(e.el), labelOf(e)])) },
    };
  }, [live]);

  const refresh = useCallback(() => {
    if (!scanningRef.current) return;
    const { layout, labels, stop } = layoutNow();
    commit((prev) => {
      // When Stop or a card appears or goes, the highlight starts again from the first group.
      // The same when replies arrive: they are what a person most needs, so they are never a lap away.
      const lead = (l: typeof layout) => (isUrgent(l[0]?.group) || l[0]?.group === "replies" ? l[0].group : null);
      // A panel opening or closing starts the highlight again too: what it was on is no longer there.
      const moved = lead(layout) !== lead(prev.layout) || isModalLayout(layout) !== isModalLayout(prev.layout);
      // A menu closing puts the highlight back on the button that opened it.
      const left = prev.layout[0]?.group === "menu" && layout[0]?.group !== "menu" && !isModalLayout(layout);
      let back: ScanPos | null = null;
      if (left && menuOpener.current) {
        const id = idOf(menuOpener.current);
        layout.forEach((g, gi) => {
          const i = g.ids.indexOf(id);
          if (i >= 0) back = { level: "item", g: gi, i };
        });
        if (document.activeElement === menuOpener.current) menuOpener.current.blur();
        menuOpener.current = null;
      }
      // A sheet closing hands the focus back to its button: that must not make the next Space press it again.
      if (prev.layout[0]?.group === "dialog" && !isModalLayout(layout) && isMenuToggle(document.activeElement)) (document.activeElement as HTMLElement).blur();
      const pos = back ?? (moved ? startPos(layout) : clampPos(prev.pos, layout));
      // The choice under the highlight is not the one the person was looking at (a reply streamed in and replaced it).
      const litOf = (pos2: ScanPos | null, l: ScanLayout) => {
        const id = pos2?.level === "item" ? l[pos2.g]?.ids[pos2.i] : undefined;
        return id ?? null;
      };
      const was = litOf(prev.pos, prev.layout);
      if (was && !moved && !back && !isModalLayout(layout) && litOf(pos, layout) !== was) changedAt.current = Date.now();
      // The question belongs to one control: once the highlight is elsewhere (or the layout changed) it is gone, and scanning goes on.
      const a = armedRef.current;
      if (a) {
        const g = pos ? layout[pos.g] : undefined;
        const on = !g || !pos ? undefined : pos.level === "item" ? g.ids[pos.i] : g.ids.length === 1 ? g.ids[0] : undefined;
        if (moved || (a.by === "scan" && on !== a.id)) arm(null);
      }
      return { layout, labels, stop, pos };
    });
  }, [commit, layoutNow, arm]);

  const api = useMemo<ScanApi>(
    () => ({
      register: (entry) => {
        entries.current.set(entry.el, entry);
        refresh();
        return () => {
          // Only if nothing has taken its place since.
          if (entries.current.get(entry.el) === entry) {
            entries.current.delete(entry.el);
            refresh();
          }
        };
      },
      has: (el) => entries.current.has(el),
      active: scanning || dwell || confirmAmbiguous,
      targetPx,
    }),
    [refresh, targetPx, scanning, dwell, confirmAmbiguous],
  );

  useEffect(() => {
    scanningRef.current = scanning;
    if (scanning) refresh();
    else commit(NONE);
  }, [scanning, refresh, commit]);

  /** Moves the highlight, and presses what it chooses. */
  const step = useCallback(
    (event: ScanEvent): boolean => {
      // Two selects this close are one press.
      if (event === "select") {
        // A press for what the person saw a moment ago must not choose what replaced it: the status line says what is lit now.
        if (Date.now() - changedAt.current < CHANGED_UNDER_MS && latest.current.pos?.level === "item") return true;
        const now = Date.now();
        if (now - lastSelect.current < settingsRef.current.selectDebounceMs) return true;
        lastSelect.current = now;
      }
      const { layout, byId, labels, stop } = layoutNow();
      // Moving on instead of pressing again lets go of the question.
      if (event === "next" && armedRef.current?.by === "scan") arm(null);
      const before = latest.current.pos;
      const result = stepScan(before, event, layout);
      commit({ layout, labels, stop, pos: result.pos });
      const chosen = result.activate ? byId.get(result.activate) : undefined;
      const again = armedRef.current;
      const confirm = chosen ? confirmOf(chosen.el) : null;
      const needs = confirm ? { text: confirm, ms: CONFIRM_ARM_MS } : chosen?.group === "emergency" && modeRef.current === "auto" ? { text: CALL_HELP, ms: EMERGENCY_ARM_MS } : null;
      if (chosen && needs && !(again?.by === "scan" && again.mode === modeRef.current && again.id === idOf(chosen.el))) {
        // It calls or speaks the moment it is pressed, so the first press only asks: the highlight waits on it.
        arm({ id: idOf(chosen.el), by: "scan", mode: modeRef.current, ...needs });
        commit({ layout, labels, stop, pos: clampPos(before, layout) });
        return true;
      }
      if (event !== "next") arm(null);
      if (chosen) {
        if (confirm) chosen.el.dataset.confirmed = "1";
        try {
          choose(chosen.el);
          // A box the switch went into keeps scanning; "Done typing" is how it is left.
          if (isTextEntry(chosen.el)) {
            scanEntered.current = true;
            setTypingByScan(true);
          }
        } finally {
          if (confirm) delete chosen.el.dataset.confirmed;
        }
      }
      return result.consumed;
    },
    [commit, layoutNow, choose, arm],
  );

  // An open panel (Settings, a menu sheet) is scanned on its own, so a switch can use it too.
  useEffect(() => {
    if (!api.active) return;
    let stop: (() => void) | null = null;
    let watching: Element | null = null;
    const sync = () => {
      const dialog = [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(-1) ?? null;
      if (dialog === watching) return;
      stop?.();
      watching = dialog;
      stop = dialog ? watchRegion(dialog, "dialog", 0, api) : null;
      setDialog(dialog);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => {
      observer.disconnect();
      stop?.();
      setDialog(null);
    };
  }, [api]);

  /** Stops whatever is speaking or running. */
  const stopNow = useCallback(() => {
    const target = live().find((e) => e.priority === "stop" && e.el !== doneRef.current);
    if (target) choose(target.el);
  }, [live, choose]);

  // "Done typing" is a choice like any other, and the first one while the switch has a box open.
  useEffect(() => {
    doneRef.current = doneEl;
    if (!doneEl) return;
    return api.register({ el: doneEl, group: "cards", order: -1, label: DONE_TYPING, priority: "stop" });
  }, [doneEl, api]);

  // The highlight itself is drawn by the stylesheet from data-scan (see globals.css).
  useEffect(() => {
    if (!scanning || !scan.pos) return;
    const { layout } = scan;
    const g = layout[scan.pos.g];
    if (!g) return;
    const byId = new Map([...entries.current.values()].map((e) => [idOf(e.el), e.el]));
    const marked: HTMLElement[] = [];
    let first: HTMLElement | null = null;
    const backLit = scan.pos.level === "item" && g.ids[scan.pos.i] === BACK_ID;
    g.ids.forEach((id, i) => {
      const el = byId.get(id);
      if (!el) return;
      const item = scan.pos?.level === "item" && scan.pos.i === i;
      // "Back" has no control of its own: the whole group is outlined, as it is before it is entered.
      if (scan.pos?.level === "group" || backLit || item) {
        el.setAttribute("data-scan", item ? "item" : "group");
        marked.push(el);
        first ??= el;
        if (item) scrollClearOfBar(el);
      }
    });
    // A lit group is brought into view by its first choice, clear of the bar.
    if ((scan.pos.level === "group" || backLit) && first) scrollClearOfBar(first);
    // Only the lit choice shows a ring: a stale focus ring on the menu button or a Close X would look lit too.
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !marked.includes(active) && !isTextEntry(active) && !marked.some((m) => m.contains(active)) && !active.closest("[data-scan-skip]")) active.blur();
    return () => marked.forEach((el) => el.removeAttribute("data-scan"));
  }, [scanning, scan]);

  // Keys: in auto mode any key chooses; in step mode Space moves on and Enter chooses. Escape backs out.
  const mode = settings.scanMode;
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  // The second press has to come soon, or Emergency is not pressed and the highlight moves on.
  // Changing the scan mode while it waits ends the question too.
  const asking = armed && (armed.by === "dwell" || armed.mode === mode) ? armed : null;
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => arm(null), asking.ms);
    return () => clearTimeout(timer);
  }, [asking, arm]);
  useEffect(() => {
    if (!scanning) return;
    const swallowed = new Set<string>();
    /** Space or Enter held in a box the switch went into: held long enough, it leaves the box. */
    let pending: { code: string; timer: ReturnType<typeof setTimeout> } | null = null;
    let tabbed = 0;
    const swallow = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      swallowed.add(e.code);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab") tabbed = Date.now();
      // Keys type only into a box a keyboard user went into (pointer or Tab); one the switch chose keeps scanning.
      const typing = e.target === entered.current && !scanEntered.current;
      if (e.key === "Escape") {
        // Out of a text box first, then out of an open question, then out of a group.
        const panel = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
        if (e.target === entered.current) {
          (e.target as HTMLElement).blur();
          swallow(e);
        } else if (question) {
          setQuestion(null);
          swallow(e);
        } else if (armedRef.current) {
          arm(null);
          swallow(e);
        } else if (step("back")) swallow(e);
        else if (menuOpener.current && menuOpener.current.getAttribute("aria-expanded") === "true") {
          // An open menu closes the way its button closes it.
          swallow(e);
          press(menuOpener.current);
        } else if (panel && !(e.target instanceof Node && panel.contains(e.target))) {
          // Focus is not inside the panel, so it would not hear Escape: close it from here.
          swallow(e);
          panel.close();
        }
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || MODIFIER_KEYS.has(e.key)) return;
      // In a box the switch chose, the keys that type still type (a keyboard, a switch keyboard, dictation). Space and Enter type
      // too; held for the long press time they leave the box. Only a key that cannot type is a switch press here.
      const inBox = scanEntered.current && entered.current instanceof HTMLElement && document.activeElement === entered.current ? entered.current : null;
      if (inBox) {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          if (pending) clearTimeout(pending.timer);
          pending = { code: e.code, timer: setTimeout(() => inBox.blur(), settingsRef.current.longPressMs) };
        }
        if (typesText(e)) return;
      }
      // A menu button that is lit and has the focus is pressed by the switch key, as Select would: Space does not just move on.
      // Focus alone is not enough: after a menu closes, focus goes back to its button, and the next Space must move on.
      const focused = document.activeElement;
      const lit = latest.current.pos?.level === "item" ? latest.current.layout[latest.current.pos.g]?.ids[latest.current.pos.i] : undefined;
      if (mode === "step" && (e.key === " " || e.key === "Enter") && isMenuToggle(focused) && lit === idOf(focused) && focused.getAttribute("aria-expanded") === "false" && entries.current.has(focused)) {
        swallow(e);
        if (!e.repeat) choose(focused);
        return;
      }
      // Many switch interfaces send arrow keys: right and down move on, like Space. Never from a control that uses arrows itself.
      const arrow = (e.key === "ArrowRight" || e.key === "ArrowDown") && !usesArrows(e.target);
      const event: ScanEvent | null = mode === "auto" ? "select" : e.key === " " || arrow ? "next" : e.key === "Enter" ? "select" : null;
      if (!event) return;
      swallow(e);
      // A held switch repeats: it counts once.
      if (!e.repeat) step(event);
    };
    // Space presses a focused button when it is let go, so that is stopped too.
    const onKeyUp = (e: KeyboardEvent) => {
      if (pending && pending.code === e.code) {
        clearTimeout(pending.timer);
        pending = null;
      }
      if (swallowed.delete(e.code)) e.preventDefault();
    };
    const onPointerDown = (e: Event) => {
      if (e.target instanceof Element && isTextEntry(e.target)) {
        entered.current = e.target;
        scanEntered.current = false;
        setTypingByScan(false);
      }
    };
    // Tab into a box is a keyboard user going in on purpose, as a tap is.
    const onFocusIn = (e: Event) => {
      if (e.target instanceof Element && isTextEntry(e.target) && Date.now() - tabbed < 300 && !scanEntered.current) entered.current = e.target;
    };
    const onFocusOut = (e: Event) => {
      if (e.target === entered.current) {
        entered.current = null;
        scanEntered.current = false;
        setTypingByScan(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("focusin", onFocusIn, true);
    return () => {
      if (pending) clearTimeout(pending.timer);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [scanning, mode, step, question, arm, choose]);

  // Auto scan: the highlight moves on by itself. It waits while a text box is being typed in.
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    if (!scanning || mode !== "auto" || !scan.layout.length || asking?.by === "scan") return;
    const timer = setTimeout(() => {
      // A box the switch went into does not hold the highlight: "Done typing" leads the cycle.
      if (document.activeElement === entered.current && !scanEntered.current) setWaited((n) => n + 1);
      else step("next");
    }, settings.scanMs);
    return () => clearTimeout(timer);
  }, [scanning, mode, settings.scanMs, scan, waited, step, asking]);

  const controlAt = useCallback((target: Element): HTMLElement | null => {
    for (let n: Element | null = target; n; n = n.parentElement) if (n instanceof HTMLElement && entries.current.has(n) && !isInactive(n)) return n;
    return null;
  }, []);

  // Dwell on Emergency asks too: the first dwell arms it, a second within 3 s calls. A tap or click is one press.
  const dwellPress = useCallback(
    (el: HTMLElement): "again" | "leave" | void => {
      const a = armedRef.current;
      const confirm = confirmOf(el);
      if ((confirm || entries.current.get(el)?.group === "emergency") && !(a?.by === "dwell" && a.id === idOf(el))) {
        arm({ id: idOf(el), by: "dwell", mode: modeRef.current, text: confirm ? confirm.replace(/^Press again/, "Dwell again") : "Dwell again to call for help", ms: confirm ? Math.max(CONFIRM_ARM_MS, 2 * settings.dwellMs + 1000) : EMERGENCY_ARM_MS });
        // Emergency: staying on it is the second dwell. A call cannot be undone, so the pointer has to leave and come back.
        return confirm ? "leave" : "again";
      }
      arm(null);
      if (confirm) el.dataset.confirmed = "1";
      try {
        choose(el);
      } finally {
        if (confirm) delete el.dataset.confirmed;
      }
    },
    [arm, choose, settings.dwellMs],
  );
  useDwell({ enabled: dwell, dwellMs: settings.dwellMs, controlAt, press: dwellPress });

  // A tap within 8 px of a second control: ask which, instead of guessing.
  useEffect(() => {
    if (!confirmAmbiguous) return;
    const onClick = (e: MouseEvent) => {
      if (e.detail === 0 || !(e.target instanceof Element)) return;
      const tapped = controlAt(e.target);
      const entry = tapped && entries.current.get(tapped);
      if (!tapped || !entry || entry.group === "confirm" || isTextEntry(tapped) || tapped instanceof HTMLSelectElement) return;
      // The replies or the tray just moved: the tap is taken as it landed, never asked about.
      if (layoutIsSettling()) return;
      // Only controls that take up room on the screen, and, with a panel open, only the panel’s: the page behind it cannot be tapped.
      // The topmost one: a sheet opened from a panel is last.
      const panel = [...document.querySelectorAll("dialog[open]")].at(-1);
      const boxes = live()
        .filter((o) => o.group !== "confirm" && (!panel || panel.contains(o.el)))
        .map((o) => ({ o, r: o.el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 || r.height > 0);
      const others = boxes.map(({ o }) => o);
      const near = nearTargets(
        e.clientX,
        e.clientY,
        idOf(tapped),
        boxes.map(({ o, r }) => ({ id: idOf(o.el), box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })),
      );
      if (!near.length) return;
      e.preventDefault();
      e.stopPropagation();
      const choices = [entry, ...near.map((id) => others.find((o) => idOf(o.el) === id)!)].slice(0, 3);
      setQuestion(choices.map((c) => ({ el: c.el, label: labelOf(c) })));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [confirmAmbiguous, controlAt, live]);

  // The screen gives up the bar's room, so nothing it covers is out of reach.
  useEffect(() => {
    if (!scanning) return;
    document.documentElement.dataset.scanBar = "on";
    return () => {
      delete document.documentElement.dataset.scanBar;
    };
  }, [scanning]);

  // The page behind an open panel is inert, so what must stay usable is put inside the panel.
  const put = (node: ReactNode) => (dialog ? createPortal(node, dialog) : node);

  const heldGroup = scanning && scan.pos ? (scan.layout[scan.pos.g]?.group ?? null) : null;
  return (
    <ScanContext.Provider value={api}>
      <ScanHoldContext.Provider value={heldGroup}>{children}</ScanHoldContext.Provider>
      {scanning &&
        put(
        <div role="group" aria-label="Switch controls" data-scan-skip className="scan-bar fixed inset-x-0 bottom-0 z-40 flex items-stretch gap-2 border-t-2 border-ink bg-surface p-2">
          <p role="status" className="line-clamp-2 min-w-0 flex-1 self-center overflow-hidden text-body leading-tight font-bold break-words">
            {asking?.by === "scan" ? asking.text : describePos(scan.pos, scan.layout, (id) => scan.labels[id] ?? "")}
          </p>
          {mode === "step" && (
            <button
              type="button"
              onClick={() => {
                (document.activeElement as HTMLElement | null)?.blur?.();
                step("next");
              }}
              className="min-h-18 min-w-20 shrink-0 rounded-control border-2 border-ink bg-raised px-3 min-[360px]:min-w-28 min-[360px]:px-5 text-body font-bold"
            >
              Next
            </button>
          )}
          {typingByScan && (
            <button
              type="button"
              ref={setDoneEl}
              onClick={() => {
                const box = entered.current;
                if (box instanceof HTMLElement) box.blur();
                entered.current = null;
                scanEntered.current = false;
                setTypingByScan(false);
              }}
              className="min-h-18 min-w-20 shrink-0 rounded-control border-2 border-ink bg-raised px-3 min-[360px]:min-w-28 min-[360px]:px-5 text-body font-bold"
            >
              {DONE_TYPING}
            </button>
          )}
          {scan.stop && (
            <button
              type="button"
              onClick={stopNow}
              className="min-h-18 min-w-20 shrink-0 rounded-control border-2 border-ink bg-cue px-3 min-[360px]:min-w-28 min-[360px]:px-5 text-body font-bold text-on-cue"
            >
              Stop
            </button>
          )}
          <button
            type="button"
            // Held down, it closes an open panel: a way out that needs no aim.
            onPointerDown={() => {
              heldClosed.current = false;
              clearTimeout(held.current);
              held.current = setTimeout(() => {
                held.current = undefined;
                if (scanEntered.current && entered.current instanceof HTMLElement) {
                  heldClosed.current = true;
                  entered.current.blur();
                  return;
                }
                const panel = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
                if (!panel) return;
                heldClosed.current = true;
                panel.close();
              }, scanEntered.current ? settingsRef.current.longPressMs : LONG_SELECT_MS);
            }}
            onPointerUp={() => clearTimeout(held.current)}
            onPointerLeave={() => clearTimeout(held.current)}
            onPointerCancel={() => clearTimeout(held.current)}
            onClick={() => {
              if (heldClosed.current) {
                heldClosed.current = false;
                return;
              }
              (document.activeElement as HTMLElement | null)?.blur?.();
              step("select");
            }}
            className="min-h-18 min-w-24 shrink-0 rounded-control border-2 border-ink bg-ink px-3 min-[360px]:min-w-36 min-[360px]:px-5 text-body font-bold text-ground"
          >
            Select
          </button>
        </div>,
        )}
      {/* Inside an open panel, like the switch bar: the page behind it is inert, so a prompt out there could not be read or answered. */}
      {asking?.by === "dwell" &&
        put(
          <p role="status" data-scan-skip className="fixed inset-x-3 top-3 z-50 mx-auto max-w-md rounded-control border-2 border-ink bg-surface p-3 text-center text-body font-bold shadow-tray">
            {asking.text}
          </p>,
        )}
      {put(<SoundNotices dwell={dwell} />)}
      {question &&
        put(
        <div role="alertdialog" aria-label="Did you mean?" className="fixed inset-x-3 top-1/4 z-50 mx-auto flex max-w-xl flex-col gap-3 rounded-2xl border-2 border-ink bg-surface p-4 shadow-tray">
          <p className="text-reply font-bold break-words">
            Did you mean {question.map((q) => `“${q.label}”`).join(" or ")}?
          </p>
          <div className="flex flex-col gap-3">
            {question.map(({ el, label }, i) => (
              <Selectable
                key={idOf(el)}
                group="confirm"
                order={i}
                autoFocus={i === 0}
                onSelect={() => {
                  setQuestion(null);
                  choose(el);
                }}
                className="min-h-14 rounded-control border-2 border-ink bg-raised px-5 text-left text-body font-bold break-words"
              >
                {label}
              </Selectable>
            ))}
            <Selectable group="confirm" order={question.length} onSelect={() => setQuestion(null)} className="min-h-14 rounded-control border-2 border-edge bg-raised px-5 text-body font-bold">
              Neither
            </Selectable>
          </div>
        </div>,
        )}
    </ScanContext.Provider>
  );
}
