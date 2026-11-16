import { secondaryButton } from "./ui";

/** Shown in the top bar while a demo is open, so nobody mistakes the example person's notes for their own. The menu beside it names the demo. */
export function DemoChip({ onSetup }: { onSetup: () => void }) {
  return (
    <p className="flex items-center gap-3 text-label">
      <span className="rounded-full bg-cue px-3 py-1 font-bold text-on-cue">Demo</span>
      <span className="hidden 2xl:inline">Nothing you do here is saved.</span>
      {/* From 1440 px; below that the bar keeps to one row, and the menu offers "Set up your own profile". */}
      <button type="button" onClick={onSetup} className={`${secondaryButton} hidden min-[90rem]:inline-block`}>
        Set up your own
      </button>
    </p>
  );
}

/**
 * On a phone, where the bar has no room for the chip: one line under it that says this is a demo of someone else, that nothing is saved,
 * and the way out. It stays while the demo is open (it is not a notice that goes by itself).
 */
export function DemoStrip({ name, onSetup }: { name: string; onSetup: () => void }) {
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border-2 border-ink bg-cue py-1 pr-1 pl-4 text-note font-bold text-on-cue">
      <p className="min-w-0 flex-1 basis-40">
        Demo: {name}. Nothing is saved.
      </p>
      <button type="button" onClick={onSetup} className="min-h-12 rounded-control border-2 border-ink bg-raised px-4 text-label font-bold text-ink">
        Set up your own
      </button>
    </div>
  );
}
