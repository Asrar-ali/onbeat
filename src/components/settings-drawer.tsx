"use client";

import { GearSix } from "@phosphor-icons/react";
import dynamic from "next/dynamic";

// The panel (and everything in it) is fetched the first time Settings is opened, or when the app is idle, not with the first page.
export const SettingsDrawer = dynamic(() => import("./settings-drawer-body").then((m) => m.SettingsDrawer), { ssr: false });

/** The gear in the top bar. */
export function SettingsButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-label="Settings"
      onClick={onOpen}
      className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-edge bg-raised shadow-lift transition-[border-color] duration-150 hover:border-ink"
    >
      <GearSix aria-hidden="true" size={22} />
    </button>
  );
}
