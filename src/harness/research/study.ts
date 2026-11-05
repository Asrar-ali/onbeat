/**
 * Research mode: whether this device has joined a study. Only a code, when, and which consent text
 * was agreed to. It is read without waiting, because the timing log tags each event as it is made.
 */
import { getStudyConfig, studyConfigHash, type StudyConfig } from "./study-config";

export interface Study {
  code: string;
  joinedAt: number;
  consentVersion: string;
}

/** The wording of the consent text. Change it whenever the words in consent.ts change. */
export const CONSENT_WORDING = "2026-11-b";

/**
 * The consent text that is in force: its wording, and a hash of the contact and REB number it shows, so
 * a change to either is a new version. Without a study config the text cannot be shown; the version then
 * carries "none".
 */
export function consentVersion(config: StudyConfig | null = getStudyConfig()): string {
  return `${CONSENT_WORDING}-${config ? studyConfigHash(config) : "none"}`;
}

const STUDY_KEY = "onbeat:study";
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,23}$/;

export const normalizeStudyCode = (raw: string): string => raw.trim().toUpperCase();
/** A normalised code: 3 to 24 letters, numbers or dashes. */
export const isStudyCode = (code: string): boolean => CODE_PATTERN.test(code);

let current: Study | null | undefined;
const listeners = new Set<() => void>();

function parse(raw: string | null): Study | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.code !== "string" || !isStudyCode(v.code)) return null;
    if (typeof v.joinedAt !== "number" || !Number.isFinite(v.joinedAt)) return null;
    if (typeof v.consentVersion !== "string" || v.consentVersion.length > 40) return null;
    return { code: v.code, joinedAt: v.joinedAt, consentVersion: v.consentVersion };
  } catch {
    return null;
  }
}

export function getStudy(): Study | null {
  if (current === undefined) {
    try {
      current = parse(localStorage.getItem(STUDY_KEY));
    } catch {
      current = null;
    }
  }
  return current;
}

function set(study: Study | null) {
  current = study;
  try {
    if (study) localStorage.setItem(STUDY_KEY, JSON.stringify(study));
    else localStorage.removeItem(STUDY_KEY);
  } catch {}
  listeners.forEach((cb) => cb());
}

/** Records that the person agreed. Throws for a code that is not one. */
export function saveStudy(rawCode: string, now: number = Date.now(), config: StudyConfig | null = getStudyConfig()): Study {
  const code = normalizeStudyCode(rawCode);
  if (!isStudyCode(code)) throw new Error("Not a study code");
  const study = { code, joinedAt: now, consentVersion: consentVersion(config) };
  set(study);
  return study;
}

export function clearStudy(): void {
  set(null);
}

export function subscribeStudy(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Makes the next read come from storage again (tests, and a reload). */
export function forgetStudy(): void {
  current = undefined;
}
