"use client";

import type { ComponentProps } from "react";
import { SettingsPanel } from "./settings-panel";
import { Sheet } from "./sheet";

/** Settings in a panel from the right edge. */
export function SettingsDrawer({ open, onClose, ...panel }: { open: boolean; onClose: () => void } & ComponentProps<typeof SettingsPanel>) {
  return (
    <Sheet open={open} onClose={onClose} title="Settings" side="right" closeLabel="Close settings">
      <SettingsPanel {...panel} onDone={onClose} />
    </Sheet>
  );
}
