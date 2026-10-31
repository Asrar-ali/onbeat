"use client";

import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode, type RefObject } from "react";
import { watchRegion } from "./regions";
import type { ScanGroup } from "./scan";
import { useScanApi } from "./scan-context";

/** The groups a control can ask for. */
export type SelectableGroup = ScanGroup;

interface Options {
  group: SelectableGroup | "confirm";
  /** Place within the group: smaller is scanned first. */
  order: number;
  /** What it is called out loud, if its text or accessible name is not enough. */
  label?: string;
  /** "stop": a control that ends something running (speech, an action). A switch reaches it first. */
  priority?: "stop";
}

/**
 * Makes one control part of switch scanning, dwell and "Did you mean?". Use it on any control that is
 * not a button; for buttons use <Selectable>. `style` is the size the person's target needs.
 */
export function useSelectable<T extends HTMLElement>({ group, order, label, priority }: Options) {
  const api = useScanApi();
  // A callback ref, so the control registers as soon as it is on the page and again if it is replaced.
  const [el, ref] = useState<T | null>(null);
  useEffect(() => (el ? api.register({ el, group, order, label, priority }) : undefined), [api, el, group, order, label, priority]);
  const style = useMemo<CSSProperties | undefined>(
    // The usual size is left to the classes, so the layout is exactly what it was.
    () => (api.targetPx > 44 ? { minWidth: api.targetPx, minHeight: api.targetPx } : undefined),
    [api.targetPx],
  );
  return { register: ref, size: style };
}

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> &
  Options & {
    /** What happens when the button is pressed: by touch or mouse, by scanning, or by dwelling. Leave out on a submit button. */
    onSelect?: () => void;
  };

/**
 * A button that every way of choosing works on: a tap, a key, a switch scanning to it, holding still on it.
 * Scanning and dwell press it the way a tap would, so `onSelect` is the one place its action lives.
 */
export const Selectable = forwardRef<HTMLButtonElement, Props>(function Selectable({ group, order, label, priority, onSelect, style, type = "button", ...rest }, forwarded) {
  const { register, size } = useSelectable<HTMLButtonElement>({ group, order, label, priority });
  const ref = useCallback(
    (el: HTMLButtonElement | null) => {
      register(el);
      if (typeof forwarded === "function") forwarded(el);
      else if (forwarded) forwarded.current = el;
    },
    [register, forwarded],
  );
  return <button {...rest} ref={ref} type={type} style={{ ...size, ...style }} onClick={onSelect} />;
});

/**
 * Makes every control inside the element a choice in `group` without changing it: for a bar or menu
 * that others fill. Pass the returned ref to the element.
 */
export function useScanRegion<T extends HTMLElement>(group: SelectableGroup, order = 0): RefObject<T | null> {
  const api = useScanApi();
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    // Their controls grow to the person's target size through the stylesheet (.big-targets in globals.css).
    root.classList.toggle("big-targets", api.targetPx > 44);
    root.style.setProperty("--target-px", `${api.targetPx}px`);
    // Nothing to track unless something scans, dwells or asks.
    return api.active ? watchRegion(root, group, order, api) : undefined;
  }, [api, group, order]);
  return ref;
}

/** A wrapper that takes no room of its own, for making controls that someone else fills part of a group. */
export function ScanRegion({ group, order = 0, children }: { group: SelectableGroup; order?: number; children: ReactNode }) {
  const ref = useScanRegion<HTMLDivElement>(group, order);
  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
}
