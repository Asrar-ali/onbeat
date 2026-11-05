/**
 * Who runs the study and its ethics approval number. Both come from the build's environment
 * (NEXT_PUBLIC_STUDY_CONTACT, NEXT_PUBLIC_STUDY_REB). Until both are set the study cannot be joined,
 * and no consent text is shown: a person must never be asked to agree to text with a placeholder in it.
 */
export interface StudyConfig {
  /** Name and email (or phone) of the person who answers participants. */
  contact: string;
  /** The Research Ethics Board approval number. */
  reb: string;
}

const clean = (raw: string | undefined): string => (raw ?? "").replace(/\s+/g, " ").trim().slice(0, 200);

/** The config, or null when either value is missing or still looks like a placeholder. `env` is for tests. */
export function getStudyConfig(env?: { contact?: string; reb?: string }): StudyConfig | null {
  // Literal property reads: Next.js replaces NEXT_PUBLIC_ variables only where they are written out in full.
  const contact = clean(env ? env.contact : process.env.NEXT_PUBLIC_STUDY_CONTACT);
  const reb = clean(env ? env.reb : process.env.NEXT_PUBLIC_STUDY_REB);
  if (!contact || !reb) return null;
  if (/[[\]]/.test(contact) || /[[\]]/.test(reb)) return null;
  return { contact, reb };
}

/** A short fixed-length hash of the config (FNV-1a, 32 bit, hex), so a changed contact or REB number is a new consent version. */
export function studyConfigHash(config: StudyConfig): string {
  let h = 0x811c9dc5;
  for (const ch of `${config.contact}\n${config.reb}`) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
