/**
 * The conversation on screen, kept in this tab's sessionStorage so a reload does not wipe it.
 * It is dropped after RESTORE_TTL_MS, when the tab closes, on "New conversation", and it is never
 * written while off the record (the caller decides that; see useSessionRestore).
 */

export const RESTORE_TTL_MS = 15 * 60_000;
const KEY = "onbeat.session";

export interface SessionSnapshot {
  v: 1;
  savedAt: number;
  profileId: string;
  placeId?: string;
  partnerId?: string;
  lines: { who: "partner" | "user"; text: string; at: number; via?: string; untrusted?: true }[];
}

export function saveSession(snap: SessionSnapshot, now: number): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...snap, v: 1, savedAt: now }));
  } catch {
    // Storage full or blocked: the conversation just won't survive a reload.
  }
}

/** Drops the saved conversation if it is this profile's: deleting a profile must not leave its words behind. */
export function clearSessionOf(profileId: string): void {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw !== null && (JSON.parse(raw) as { profileId?: unknown })?.profileId === profileId) sessionStorage.removeItem(KEY);
  } catch {
    // Unreadable or blocked: nothing that can be matched to the profile.
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear if storage is blocked.
  }
}

function isLine(x: unknown): x is SessionSnapshot["lines"][number] {
  if (typeof x !== "object" || x === null) return false;
  const l = x as Record<string, unknown>;
  return (l.who === "partner" || l.who === "user") && typeof l.text === "string" && typeof l.at === "number";
}

/** The saved conversation, or null when there is none, it is too old, or it can't be read (then it is removed). */
export function loadSession(now: number): SessionSnapshot | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const s = JSON.parse(raw) as Record<string, unknown>;
    if (s.v !== 1) return null;
    if (typeof s.savedAt !== "number" || typeof s.profileId !== "string" || !Array.isArray(s.lines) || !s.lines.every(isLine)) throw new Error("shape");
    if (now - s.savedAt > RESTORE_TTL_MS) {
      clearSession();
      return null;
    }
    return {
      v: 1,
      savedAt: s.savedAt,
      profileId: s.profileId,
      ...(typeof s.placeId === "string" ? { placeId: s.placeId } : {}),
      ...(typeof s.partnerId === "string" ? { partnerId: s.partnerId } : {}),
      // Only the known fields come back from storage.
      lines: s.lines.map((l) => ({
        who: l.who,
        text: l.text,
        at: l.at,
        ...(typeof l.via === "string" && l.untrusted === true ? { via: l.via, untrusted: true as const } : {}),
      })),
    };
  } catch {
    clearSession();
    return null;
  }
}
