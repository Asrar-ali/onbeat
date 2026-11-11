"use client";

import { useSyncExternalStore } from "react";
import { getServerSettings, getSettings, subscribeSettings } from "@/lib/settings";
import { pictureForReply, pictureForWord } from "./pictures";

/** Whether "Show pictures" is on. Off on the server and until the person turns it on. */
export function usePicturesOn(): boolean {
  return useSyncExternalStore(subscribeSettings, () => getSettings().pictures, () => getServerSettings().pictures);
}

/**
 * A small picture shown before a word or line, when Show pictures is on and the text has one. Hidden from
 * assistive technology: the words are the label, so a picture is never the only thing there. `line` finds the
 * one key word in a longer line; without it the whole text is one word.
 */
export function PictureCue({ text, line = false, className = "" }: { text: string; line?: boolean; className?: string }) {
  const on = usePicturesOn();
  if (!on) return null;
  const emoji = line ? pictureForReply(text) : pictureForWord(text);
  if (!emoji) return null;
  return (
    <span aria-hidden="true" data-picture className={`shrink-0 leading-none ${className}`}>
      {emoji}
    </span>
  );
}
