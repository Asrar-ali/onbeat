import { useEffect } from "react";

/**
 * Names the browser tab (and the task switcher, history and screen-reader tab list) for a screen that is
 * part of the one page, such as Ask OnBeat. The title it found comes back when the screen goes away.
 */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const before = document.title;
    document.title = `${title} – OnBeat`;
    return () => {
      document.title = before;
    };
  }, [title]);
}
