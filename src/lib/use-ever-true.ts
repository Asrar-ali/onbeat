import { useState } from "react";

/**
 * True from the first render in which `value` is true, and from then on. For a panel that is fetched
 * the first time it is opened and stays mounted afterwards, so it can slide closed.
 */
export function useEverTrue(value: boolean): boolean {
  const [ever, setEver] = useState(value);
  if (value && !ever) setEver(true);
  return ever;
}
