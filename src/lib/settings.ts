/**
 * Display, keyboard and caption settings, kept in localStorage. The theme key is also
 * read by the script in layout.tsx before first paint.
 */

export const THEMES = ["system", "light", "dark", "contrast"] as const;
export type ThemeChoice = (typeof THEMES)[number];

export const CAPTION_SIZES = ["s", "m", "l", "xl"] as const;
export type CaptionSize = (typeof CAPTION_SIZES)[number];
/** How much larger or smaller the other person's captions and the thread's text are than usual. */
export const CAPTION_SCALE: Record<CaptionSize, number> = { s: 0.875, m: 1, l: 1.25, xl: 1.5 };

export const FLOOR_TONES = ["polite", "casual"] as const;
export type FloorTone = (typeof FLOOR_TONES)[number];

export const SCAN_MODES = ["auto", "step"] as const;
/** Auto moves the highlight by itself; step moves it one choice per press. */
export type ScanMode = (typeof SCAN_MODES)[number];
/** How long the highlight stays on a choice in auto scan, in ms. */
export const SCAN_MS = { min: 600, max: 3000, default: 1500 } as const;
/** How long to hold still on a choice to pick it, in ms. */
export const DWELL_MS = { min: 500, max: 2000, default: 800 } as const;
/** How long the select switch is held to leave a text box, in ms. */
export const LONG_PRESS_MS = { min: 500, max: 3000, default: 1000 } as const;
/** After a select, further selects this soon are ignored (a shaky hand or a switch that bounces), in ms. */
export const SELECT_DEBOUNCE_MS = { min: 0, max: 1000, default: 250 } as const;

export interface Settings {
  theme: ThemeChoice;
  digitKeys: boolean;
  /** Send the other person's finished lines to the caption service (ElevenLabs Scribe, or Deepgram Nova-3 as backup) for more accurate captions. Off until the user turns it on. */
  cloudCaptions: boolean;
  /** Suggest notes from conversations. Off until the user turns it on. */
  learning: boolean;
  /** When the other person pauses for a moment and carries on, their words stay in one line. On unless the user turns it off. */
  joinLines: boolean;
  captionSize: CaptionSize;
  /** Wording of the floor bar's lines. */
  floorTone: FloorTone;
  /** Say the floor bar's hold line when the user starts typing while the other person is still talking. */
  autoHold: boolean;
  /** Buzz the phone (where it can) when the other person says something new. Off until the user turns it on. */
  buzz: boolean;
  /** Keep a content-free log of timings on this device, for the stats in Settings. Off until the user turns it on. */
  metricsLog: boolean;
  /** The first-Listen sheet about what leaves the device has been answered. */
  privacyChoicesAsked: boolean;
  /** Switch scanning: whether the highlight moves by itself or one press at a time. */
  scanMode: ScanMode;
  /** Switch scanning: how long auto scan stays on a choice, in ms. */
  scanMs: number;
  /** Dwell: how long to hold still on a choice to pick it, in ms. */
  dwellMs: number;
  /** Switch scanning: holding select this long leaves a text box, in ms. */
  longPressMs: number;
  /** Switch scanning: selects closer together than this are one, in ms. */
  selectDebounceMs: number;
  /** Show a small picture (emoji) beside words on chips, phrases and replies. Never replaces the words. Off until turned on. */
  pictures: boolean;
  /** For this page only, never saved: nothing is queued for suggested notes and Clearer captions are off. */
  offTheRecord: boolean;
}

const THEME_KEY = "onbeat:theme";
const DIGIT_KEYS_KEY = "onbeat:digit-keys";
const CLOUD_CAPTIONS_KEY = "onbeat:cloud-captions";
const LEARNING_KEY = "onbeat:learning";
const LEARNING_TOLD_KEY = "onbeat:learning-told";
const JOIN_LINES_KEY = "onbeat:join-lines";
const CAPTION_SIZE_KEY = "onbeat:caption-size";
const FLOOR_TONE_KEY = "onbeat:floor-tone";
const AUTO_HOLD_KEY = "onbeat:auto-hold";
const BUZZ_KEY = "onbeat:buzz";
/** No longer written; see legacySimpleLanguage. */
const SIMPLE_LANGUAGE_KEY = "onbeat:simple-language";
const PRIVACY_ASKED_KEY = "onbeat:privacy-asked";
const METRICS_KEY = "onbeat:metrics";
const SCAN_MODE_KEY = "onbeat:scan-mode";
const SCAN_MS_KEY = "onbeat:scan-ms";
const DWELL_MS_KEY = "onbeat:dwell-ms";
const LONG_PRESS_MS_KEY = "onbeat:long-press-ms";
const SELECT_DEBOUNCE_MS_KEY = "onbeat:select-debounce-ms";
const PICTURES_KEY = "onbeat:pictures";

/** A saved number inside its range, or the default. */
function inRange(raw: string | null, range: { min: number; max: number; default: number }): number {
  const n = Number(raw);
  return raw !== null && Number.isFinite(n) ? Math.min(range.max, Math.max(range.min, Math.round(n))) : range.default;
}

let current: Settings | null = null;
const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Storage can be blocked (private windows, site settings); the choice still holds for this page. */
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}

export function getSettings(): Settings {
  if (!current) {
    const theme = read(THEME_KEY);
    const size = read(CAPTION_SIZE_KEY);
    const tone = read(FLOOR_TONE_KEY);
    current = {
      theme: THEMES.includes(theme as ThemeChoice) ? (theme as ThemeChoice) : "system",
      digitKeys: read(DIGIT_KEYS_KEY) !== "off",
      // Only a saved "on" turns these on: someone who never chose has them off. Earlier versions
      // saved "on" for cloud captions and nothing for notes; a saved "off" stays off.
      cloudCaptions: read(CLOUD_CAPTIONS_KEY) === "on",
      learning: read(LEARNING_KEY) === "on",
      joinLines: read(JOIN_LINES_KEY) !== "off",
      captionSize: CAPTION_SIZES.includes(size as CaptionSize) ? (size as CaptionSize) : "m",
      floorTone: FLOOR_TONES.includes(tone as FloorTone) ? (tone as FloorTone) : "polite",
      autoHold: read(AUTO_HOLD_KEY) === "on",
      buzz: read(BUZZ_KEY) === "on",
      metricsLog: read(METRICS_KEY) === "on",
      privacyChoicesAsked: read(PRIVACY_ASKED_KEY) === "yes",
      scanMode: read(SCAN_MODE_KEY) === "step" ? "step" : "auto",
      scanMs: inRange(read(SCAN_MS_KEY), SCAN_MS),
      dwellMs: inRange(read(DWELL_MS_KEY), DWELL_MS),
      longPressMs: inRange(read(LONG_PRESS_MS_KEY), LONG_PRESS_MS),
      selectDebounceMs: inRange(read(SELECT_DEBOUNCE_MS_KEY), SELECT_DEBOUNCE_MS),
      pictures: read(PICTURES_KEY) === "on",
      offTheRecord: false,
    };
  }
  return current;
}

const SERVER_SETTINGS: Settings = {
  theme: "system",
  digitKeys: true,
  cloudCaptions: false,
  learning: false,
  joinLines: true,
  captionSize: "m",
  floorTone: "polite",
  autoHold: false,
  buzz: false,
  metricsLog: false,
  privacyChoicesAsked: false,
  scanMode: "auto",
  scanMs: SCAN_MS.default,
  dwellMs: DWELL_MS.default,
  longPressMs: LONG_PRESS_MS.default,
  selectDebounceMs: SELECT_DEBOUNCE_MS.default,
  pictures: false,
  offTheRecord: false,
};
export const getServerSettings = (): Settings => SERVER_SETTINGS;

export function subscribeSettings(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function update(patch: Partial<Settings>) {
  current = { ...getSettings(), ...patch };
  listeners.forEach((cb) => cb());
}

export function setTheme(theme: ThemeChoice) {
  write(THEME_KEY, theme === "system" ? null : theme);
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  update({ theme });
}

export function setDigitKeys(on: boolean) {
  write(DIGIT_KEYS_KEY, on ? null : "off");
  update({ digitKeys: on });
}

/** Saved either way, so a choice the user made can be told apart from no choice at all. */
export function setCloudCaptions(on: boolean) {
  write(CLOUD_CAPTIONS_KEY, on ? "on" : "off");
  update({ cloudCaptions: on });
}

export function setLearning(on: boolean) {
  write(LEARNING_KEY, on ? "on" : "off");
  update({ learning: on });
}

/**
 * The first-Listen sheet was confirmed: both choices are saved and the question is marked as asked,
 * in one step, so nothing changes until then.
 */
export function confirmPrivacyChoices(choices: { cloudCaptions: boolean; learning: boolean }) {
  write(CLOUD_CAPTIONS_KEY, choices.cloudCaptions ? "on" : "off");
  write(LEARNING_KEY, choices.learning ? "on" : "off");
  write(PRIVACY_ASKED_KEY, "yes");
  update({ ...choices, privacyChoicesAsked: true });
}

export function setCaptionSize(size: CaptionSize) {
  write(CAPTION_SIZE_KEY, size === "m" ? null : size);
  update({ captionSize: size });
}

export function setFloorTone(tone: FloorTone) {
  write(FLOOR_TONE_KEY, tone === "polite" ? null : tone);
  update({ floorTone: tone });
}

export function setBuzz(on: boolean) {
  write(BUZZ_KEY, on ? "on" : null);
  update({ buzz: on });
}

/** The pattern buzzed for each new line from the other person. */
export const BUZZ_PATTERN = [200, 100, 200];

/** Buzzes if the browser can; does nothing, silently, where it cannot (iPhone Safari has no vibrate). */
export function buzzNow(): boolean {
  try {
    return typeof navigator !== "undefined" && typeof navigator.vibrate === "function" && navigator.vibrate(BUZZ_PATTERN);
  } catch {
    return false;
  }
}

export function setScanMode(mode: ScanMode) {
  write(SCAN_MODE_KEY, mode === "auto" ? null : mode);
  update({ scanMode: mode });
}

export function setScanMs(ms: number) {
  const next = inRange(String(ms), SCAN_MS);
  write(SCAN_MS_KEY, next === SCAN_MS.default ? null : String(next));
  update({ scanMs: next });
}

export function setDwellMs(ms: number) {
  const next = inRange(String(ms), DWELL_MS);
  write(DWELL_MS_KEY, next === DWELL_MS.default ? null : String(next));
  update({ dwellMs: next });
}

export function setAutoHold(on: boolean) {
  write(AUTO_HOLD_KEY, on ? "on" : null);
  update({ autoHold: on });
}

/**
 * "Fewer, simpler replies" was a setting of its own before abilities. It is now `reading: "short"` in
 * the ability profile; this only reads what an earlier version saved, so that choice carries over.
 */
export function legacySimpleLanguage(): boolean {
  return read(SIMPLE_LANGUAGE_KEY) === "on";
}

export function setMetricsLog(on: boolean) {
  write(METRICS_KEY, on ? "on" : null);
  update({ metricsLog: on });
}

/** Not written anywhere: it ends with the page. */
export function setOffTheRecord(on: boolean) {
  update({ offTheRecord: on });
}

/** Whether finished lines go to the caption service: the setting, unless this conversation is off the record. */
export function cloudCaptionsActive(settings: Settings = getSettings()): boolean {
  return settings.cloudCaptions && !settings.offTheRecord;
}

export function setJoinLines(on: boolean) {
  write(JOIN_LINES_KEY, on ? null : "off");
  update({ joinLines: on });
}

/** Set once the user has been told notes are suggested; holds for this page even when storage is blocked. */
let toldThisPage = false;

export function learningTold(): boolean {
  return toldThisPage || read(LEARNING_TOLD_KEY) === "yes";
}

export function markLearningTold() {
  toldThisPage = true;
  write(LEARNING_TOLD_KEY, "yes");
}

/** Drops the cached settings so the next read comes from storage. For tests. */
export function forgetSettings() {
  current = null;
  toldThisPage = false;
}

export function setLongPressMs(ms: number) {
  const next = inRange(String(ms), LONG_PRESS_MS);
  write(LONG_PRESS_MS_KEY, next === LONG_PRESS_MS.default ? null : String(next));
  update({ longPressMs: next });
}

export function setSelectDebounceMs(ms: number) {
  const next = inRange(String(ms), SELECT_DEBOUNCE_MS);
  write(SELECT_DEBOUNCE_MS_KEY, next === SELECT_DEBOUNCE_MS.default ? null : String(next));
  update({ selectDebounceMs: next });
}

/** Saved either way, so a choice the person made can be told apart from no choice at all. */
export function setPictures(on: boolean) {
  write(PICTURES_KEY, on ? "on" : "off");
  update({ pictures: on });
}

/** Setup: someone who finds reading hard starts with pictures on. Never overrides a choice already made. */
export function applyPicturesDefault(reading: "full" | "short" | "keywords") {
  if (reading !== "full" && read(PICTURES_KEY) === null) setPictures(true);
}
