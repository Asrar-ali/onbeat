import type { Persona } from "@/data/personas";
import { openBrowserRegistry, type ProfileRegistry } from "@/lib/profiles/registry";
import { MemoryStore } from "./store";
import { createBrowserEmbedder, type WorkerEmbedder } from "./worker-embedder";

let registry: Promise<ProfileRegistry> | null = null;
let embedder: WorkerEmbedder | null | undefined;

/** One embedding worker for every profile opened in this tab. */
function sharedEmbedder(): WorkerEmbedder | null {
  if (embedder === undefined) embedder = createBrowserEmbedder();
  return embedder;
}

export function getBrowserRegistry(): Promise<ProfileRegistry> {
  registry ??= openBrowserRegistry();
  return registry;
}

/** The open store of each profile, per registry. Two copies of one profile would each save their own snapshot over the other's. */
const open = new WeakMap<ProfileRegistry, Map<string, Promise<MemoryStore>>>();

/** The profile's memory. Every caller gets the same store for the same registry and profile until it is closed. */
export function openProfileMemory(reg: ProfileRegistry, id: string): Promise<MemoryStore> {
  let stores = open.get(reg);
  if (!stores) open.set(reg, (stores = new Map()));
  const existing = stores.get(id);
  if (existing) return existing;
  const opening = MemoryStore.create({ persist: reg.persistFor(id), embedder: sharedEmbedder() });
  stores.set(id, opening);
  // A store that failed to open is not kept, so the next caller tries again.
  opening.catch(() => {
    if (stores.get(id) === opening) stores.delete(id);
  });
  return opening;
}

/** Forgets the open store, so the next open reads the profile from storage again. */
export function closeProfileMemory(reg: ProfileRegistry, id: string): void {
  open.get(reg)?.delete(id);
}

/** An example person's notes in memory only: a demo is never saved. */
export async function openDemoMemory(persona: Persona): Promise<MemoryStore> {
  const store = await MemoryStore.create({ embedder: sharedEmbedder() });
  await store.replaceAll(persona.notes, persona.phrases);
  return store;
}
