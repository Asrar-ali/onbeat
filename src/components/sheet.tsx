"use client";

import { X } from "@phosphor-icons/react";
import { useEffect, useId, useRef, type ReactNode } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  /** "bottom" slides up from the bottom edge (phones); "right" is a side panel. */
  side?: "bottom" | "right";
  /** The close button's accessible name, e.g. "Close settings". */
  closeLabel: string;
  /** For a switch: the header's close button comes after the sheet's own controls, which then lead the scan. */
  closeScansLast?: boolean;
  /** False when the sheet's own body has a Close button: one way to close, not two (Escape and the backdrop still work). */
  headerClose?: boolean;
  children: ReactNode;
}

// Safari doesn't focus a button when it's clicked, so a sheet opened by a click would have nothing to
// give focus back to. The last button clicked stands in for it.
let lastClicked: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => (lastClicked = e.target instanceof Element ? e.target.closest<HTMLElement>("button, a[href], [role='button']") : null), true);
}

/**
 * A modal panel on a native <dialog>: focus stays inside, the page behind is inert, and
 * Escape, the close button or the backdrop close it. Focus goes back to what opened it.
 */
export function Sheet({ open, onClose, title, side = "bottom", closeLabel, closeScansLast, headerClose = true, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : lastClicked;
      dialog.showModal();
      // The browser puts focus on the first button, the X, which then shows a ring nobody asked for. If that is all
      // that happened, the title takes focus instead (it has no ring); a field that asked for focus keeps it.
      if (document.activeElement === closeButton.current) heading.current?.focus();
    } else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`sheet ${side === "right" ? "sheet-right" : "sheet-bottom"}`}
      onClose={() => {
        // Only when focus would otherwise be lost: something opened from inside may have taken it.
        const active = document.activeElement;
        if (!active || active === document.body || ref.current?.contains(active)) opener.current?.focus();
        opener.current = null;
        onCloseRef.current();
      }}
      onKeyDown={(e) => {
        // Handled here, not by the browser, so the screen's own Escape (stop speaking, clear the box) doesn't run too.
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        ref.current?.close();
      }}
      onClick={(e) => {
        // A click on the backdrop lands on the dialog element itself, but so does one on its own
        // padding or empty space. Only a click outside the dialog's box is a backdrop click.
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        if (outside) ref.current?.close();
      }}
    >
      {open && (
        <>
          <div className="sheet-head flex items-center justify-between gap-3">
            <h2 id={titleId} ref={heading} tabIndex={-1} className="min-w-0 text-reply font-bold [overflow-wrap:anywhere]">
              {title}
            </h2>
            {headerClose && (
            <button
              ref={closeButton}
              type="button"
              aria-label={closeLabel}
              data-scan-order={closeScansLast ? 100 : undefined}
              onClick={() => ref.current?.close()}
              className="press grid size-12 shrink-0 place-items-center rounded-full border-2 border-edge-strong bg-raised hover:border-ink"
            >
              <X aria-hidden="true" size={24} weight="bold" />
            </button>
            )}
          </div>
          <div className="sheet-body flex flex-col gap-4">{children}</div>
        </>
      )}
    </dialog>
  );
}
