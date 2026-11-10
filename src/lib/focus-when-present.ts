/**
 * Scrolls to an element and focuses it as soon as it exists: a panel that has just been opened mounts its contents
 * a frame later. Looks once per frame for up to `frames` frames, then gives up. Returns a cancel function.
 */
export function focusWhenPresent(id: string, frames = 60): () => void {
  let left = frames;
  let handle = 0;
  const look = () => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ block: "start" });
      el.focus({ preventScroll: true });
      return;
    }
    if (--left > 0) handle = requestAnimationFrame(look);
  };
  handle = requestAnimationFrame(look);
  return () => cancelAnimationFrame(handle);
}
