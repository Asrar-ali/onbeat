import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";

/**
 * The emergency card: what the device says out loud for the person, and who to call. It is kept per
 * profile in the profile database on this device, so it works with no network. Nothing about it is
 * ever sent to a server.
 */
export interface EmergencyCard {
  message: string;
  contacts: { name: string; phone: string }[];
}

export const DEFAULT_EMERGENCY_MESSAGE = "I need help. I can't speak well. Please call for help.";

export const MESSAGE_MAX = 300;
export const CONTACTS_MAX = 5;
const NAME_MAX = 60;

export const emergencyKey = (profileId: string) => `emergency:${profileId}`;

let browserKv: KeyValue | null = null;
const defaultKv = () => (browserKv ??= idbKeyValue());

const PHONE = /^\+?[\d\s().-]{2,30}$/;

/** Digits, spaces and + ( ) . - only, with at least three digits. */
export const isPhone = (phone: string) => PHONE.test(phone) && phone.replace(/\D/g, "").length >= 3;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max).trim() : "");

/** A card made safe to say and to link to, whatever was stored: bad contacts are dropped, an empty message becomes the default. */
export function normalizeEmergency(raw: unknown): EmergencyCard {
  const o = raw && typeof raw === "object" ? (raw as { message?: unknown; contacts?: unknown }) : {};
  const contacts: EmergencyCard["contacts"] = [];
  for (const c of Array.isArray(o.contacts) ? o.contacts : []) {
    if (contacts.length >= CONTACTS_MAX) break;
    const phone = text((c as { phone?: unknown } | null)?.phone, 30);
    if (!isPhone(phone)) continue;
    contacts.push({ name: text((c as { name?: unknown }).name, NAME_MAX) || "Contact", phone });
  }
  return { message: text(o.message, MESSAGE_MAX) || DEFAULT_EMERGENCY_MESSAGE, contacts };
}

export async function loadEmergency(profileId: string, kv: KeyValue = defaultKv()): Promise<EmergencyCard> {
  try {
    return normalizeEmergency(await kv.get<unknown>(emergencyKey(profileId)));
  } catch {
    return normalizeEmergency(null);
  }
}

export async function saveEmergency(profileId: string, card: EmergencyCard, kv: KeyValue = defaultKv()): Promise<void> {
  await kv.set(emergencyKey(profileId), normalizeEmergency(card));
}

/** The link that dials `phone` on the person's phone: digits and a leading plus only. */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
