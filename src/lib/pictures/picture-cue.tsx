"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getServerSettings, getSettings, subscribeSettings } from "@/lib/settings";

type Pictures = typeof import("./pictures");

/** The word map is a separate chunk: it is fetched only once Show pictures is on, never on first load. */
let loaded: Pictures | null = null;
let loading: Promise<Pictures> | null = null;
function loadPictures(): Promise<Pictures> {
  loading ??= import("./pictures").then((m) => (loaded = m));
  return loading;
}

/** Whether "Show pictures" is on. Off on the server and until the person turns it on. */
export function usePicturesOn(): boolean {
  return useSyncExternalStore(subscribeSettings, () => getSettings().pictures, () => getServerSettings().pictures);
}

/** The picture map, once it has loaded; null while the setting is off or it is on its way. */
function usePictureMap(on: boolean): Pictures | null {
  const [map, setMap] = useState<Pictures | null>(loaded);
  useEffect(() => {
    if (!on || map) return;
    let live = true;
    loadPictures()
      .then((m) => live && setMap(m))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [on, map]);
  return on ? map : null;
}

/**
 * A small picture shown before a word or line, when Show pictures is on and the text has one. Hidden from
 * assistive technology: the words are the label, so a picture is never the only thing there. `line` finds the
 * one key word in a longer line; without it the whole text is one word. Nothing is drawn until the map has loaded.
 */
export function PictureCue({ text, line = false, className = "" }: { text: string; line?: boolean; className?: string }) {
  const map = usePictureMap(usePicturesOn());
  if (!map) return null;
  const emoji = line ? map.pictureForReply(text) : map.pictureForWord(text);
  if (!emoji) return null;
  return (
    <span aria-hidden="true" data-picture className={`shrink-0 leading-none ${className}`}>
      {emoji}
    </span>
  );
}
