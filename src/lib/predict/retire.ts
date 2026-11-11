/** Open predictors, so deleting a profile can stop them from saving again. Tiny, so it is not part of the lazy engine. */
const open = new Map<string, Set<() => void>>();

/** Registers what to do when the profile is deleted. Returns a function that takes it back. */
export function onRetire(profileId: string, close: () => void): () => void {
  const set = open.get(profileId) ?? new Set();
  set.add(close);
  open.set(profileId, set);
  return () => {
    set.delete(close);
    if (!set.size) open.delete(profileId);
  };
}

export function retirePredictor(profileId: string): void {
  for (const close of [...(open.get(profileId) ?? [])]) close();
  open.delete(profileId);
}
