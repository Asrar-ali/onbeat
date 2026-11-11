"use client";

import { usePicturesOn } from "@/lib/pictures/picture-cue";
import { setPictures } from "@/lib/settings";

/** Settings: show a small picture before words. The words always stay. */
export function PicturesSetting() {
  const on = usePicturesOn();
  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => setPictures(e.target.checked)}
          aria-describedby="pictures-hint"
          className="size-6 shrink-0 accent-ink"
        />
        Show pictures
      </label>
      <p id="pictures-hint" className="text-note text-muted">
        A small picture appears before words and replies that have one. The words are always there too.
      </p>
    </div>
  );
}
