"use client";

import { DotsThree } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { secondaryButton } from "./ui";

/** One entry of a menu in the top bar: an icon, its name, and what it does. */
export interface MenuAction {
  id: string;
  label: string;
  icon: ReactNode;
  onSelect: () => void;
}

/** The buttons of a menu's entries, one under the other. `onPick` runs first, so the menu can close and give focus back before the entry acts. */
export function MenuActions({ actions, onPick, className = "" }: { actions: MenuAction[]; onPick?: () => void; className?: string }) {
  return (
    <>
      {actions.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => {
            onPick?.();
            a.onSelect();
          }}
          className={`flex min-h-14 w-full items-center gap-3 border-b border-edge bg-raised px-4 text-left text-body font-bold first:rounded-t-card last:rounded-b-card last:border-b-0 hover:bg-ground active:bg-ground ${className}`}
        >
          <span aria-hidden="true" className="shrink-0">
            {a.icon}
          </span>
          {a.label}
        </button>
      ))}
    </>
  );
}

/**
 * The "More" button in the top bar, for the entries a person needs now and then (Read a letter, Share).
 * It keeps the bar to one row. `note` is something that is going on behind it ("sharing on their phone"):
 * the button turns dark and says so in its name, so it is never hidden from someone who needs to stop it.
 */
export function MoreMenu({ actions, note, labelled = false }: { actions: MenuAction[]; note?: string; labelled?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Clicking elsewhere closes the panel, as with any menu that isn't modal.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  if (actions.length === 0) return null;
  return (
    <div
      ref={wrapRef}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        setOpen(false);
        toggleRef.current?.focus();
      }}
    >
      <button
        ref={toggleRef}
        type="button"
        aria-label={note ? `More, ${note}` : "More"}
        title="More"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        data-scan-menu-button=""
        onClick={() => setOpen((o) => !o)}
        className={`${labelled ? "flex min-h-12 items-center gap-2 px-4 text-body font-bold" : "grid size-12 place-items-center"} shrink-0 rounded-full border-2 shadow-lift transition-[border-color] duration-150 hover:border-ink ${
          note ? "border-ink bg-ink text-ground" : "border-edge bg-raised"
        }`}
      >
        <DotsThree aria-hidden="true" size={26} weight="bold" />
        {labelled && <span>More</span>}
      </button>
      {open && (
        <div id={`${id}-panel`} data-scan-menu="" className="absolute top-full right-0 z-20 mt-2 flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-2 rounded-card border border-edge bg-surface p-3 shadow-tray">
          <div className="flex flex-col rounded-card border border-edge">
          <MenuActions
            actions={actions}
            onPick={() => {
              // Focus goes to the button first, so a sheet the entry opens gives focus back to it when it closes.
              toggleRef.current?.focus();
              setOpen(false);
            }}
          />
          </div>
          {/* Last in the scan: a switch can always leave the menu. */}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              toggleRef.current?.focus();
            }}
            className={`${secondaryButton} w-full`}
          >
            Close menu
          </button>
        </div>
      )}
    </div>
  );
}
