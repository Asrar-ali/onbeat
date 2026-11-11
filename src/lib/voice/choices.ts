export type Gender = "female" | "male";
export type Accent = "american" | "canadian" | "british";
export type Speed = "slower" | "normal" | "faster";

/**
 * Where the voice is made: "server" is OnBeat's voice service (the default), "device" is the voice built
 * into the phone or computer, "on-device-ai" is a natural voice that runs in this browser (Kokoro) after a one-time download.
 */
export type EngineChoice = "server" | "device" | "on-device-ai";

/** A voice from the operator's ElevenLabs account (a person's cloned voice, say). The key stays on the server. */
export interface CustomVoice {
  provider: "elevenlabs";
  voiceId: string;
  /** For the summary only. */
  name?: string;
}

/** v: 2 marks a Chatterbox choice; a stored value without it is an older Kokoro choice (see migrateChoice). */
export interface VoiceChoice {
  gender: Gender;
  accent: Accent;
  style: string;
  speed: Speed;
  /** Missing means "server". */
  engine?: EngineChoice;
  /** Used with the "server" engine. The OnBeat voice above is what speaks when ElevenLabs can't. */
  custom?: CustomVoice;
  v: 2;
}

function validCustom(v: unknown): CustomVoice | null {
  if (!v || typeof v !== "object") return null;
  const { provider, voiceId, name } = v as Record<string, unknown>;
  if (provider !== "elevenlabs" || typeof voiceId !== "string" || !/^[A-Za-z0-9]{8,64}$/.test(voiceId)) return null;
  return { provider, voiceId, ...(typeof name === "string" && name ? { name: name.slice(0, 80) } : {}) };
}

/** The choice with this ElevenLabs voice, or with none (null). */
export function withCustomVoice(c: VoiceChoice, custom: CustomVoice | null): VoiceChoice {
  const next: VoiceChoice = { ...c };
  delete next.custom;
  return custom ? { ...next, custom } : next;
}

/** The `voice` sent to /api/speak: the person's ElevenLabs voice as "eleven:<id>" on the server engine, else the OnBeat voice's id. */
export function speakVoice(c: VoiceChoice): string {
  return c.custom && engineOf(c) === "server" ? `eleven:${c.custom.voiceId}` : voiceId(c);
}

export const DEFAULT_VOICE: VoiceChoice = { gender: "female", accent: "american", style: "bright", speed: "normal", v: 2 };

export const ON_DEVICE_AI_SIZE_NOTICE = "About 90 MB, downloads once";

export const ENGINES: { value: EngineChoice; label: string; hint: string }[] = [
  { value: "server", label: "OnBeat voice", hint: "A natural voice from OnBeat's voice service. Needs internet." },
  { value: "device", label: "Device voice", hint: "The voice built into this device. Works offline." },
  { value: "on-device-ai", label: "On-device AI voice", hint: "A natural voice that runs in this browser. Works offline." },
];

export function engineOf(c: { engine?: EngineChoice }): EngineChoice {
  return c.engine ?? "server";
}

export function isVoiceEngine(v: unknown): v is EngineChoice {
  return ENGINES.some((e) => e.value === v);
}

/** The choice with this engine; "server" is the default, so it is stored as no engine at all. */
export function withEngine(c: VoiceChoice, engine: EngineChoice): VoiceChoice {
  const next: VoiceChoice = { ...c };
  delete next.engine;
  return engine === "server" ? next : { ...next, engine };
}

export const GENDERS: { value: Gender; label: string }[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
];
export const ACCENTS: { value: Accent; label: string }[] = [
  { value: "american", label: "American" },
  { value: "canadian", label: "Canadian" },
  { value: "british", label: "British" },
];
export const SPEEDS: { value: Speed; label: string; rate: number }[] = [
  { value: "slower", label: "Slower", rate: 0.85 },
  { value: "normal", label: "Normal", rate: 1 },
  { value: "faster", label: "Faster", rate: 1.15 },
];

export interface Style {
  value: string;
  label: string;
  /** The voice server's id (voice-server/voices.py). */
  id: string;
  /** The Kokoro voice that speaks when Chatterbox can't. */
  backup: string;
}

/** Picked by ear by the owner (2026-10-01); style words from measured pitch, pace and tone. */
const TABLE: Record<Gender, Record<Accent, Style[]>> = {
  female: {
    american: [
      { value: "bright", label: "Bright", id: "f_us_bright", backup: "af_heart" },
      { value: "clear", label: "Clear", id: "f_us_clear", backup: "af_bella" },
      { value: "calm", label: "Calm", id: "f_us_calm", backup: "af_nicole" },
      { value: "warm", label: "Warm", id: "f_us_warm", backup: "af_heart" },
    ],
    canadian: [{ value: "lively", label: "Lively", id: "f_ca_lively", backup: "af_bella" }],
    british: [
      { value: "calm", label: "Calm", id: "f_gb_calm", backup: "bf_emma" },
      { value: "bright", label: "Bright", id: "f_gb_bright", backup: "bf_isabella" },
    ],
  },
  male: {
    american: [{ value: "deep", label: "Deep", id: "m_us_deep", backup: "am_fenrir" }],
    canadian: [{ value: "warm", label: "Warm", id: "m_ca_warm", backup: "am_michael" }],
    british: [
      { value: "calm", label: "Calm", id: "m_gb_calm", backup: "bm_george" },
      { value: "warm", label: "Warm", id: "m_gb_warm", backup: "bm_fable" },
      { value: "bright", label: "Bright", id: "m_gb_bright", backup: "bm_fable" },
      { value: "gentle", label: "Gentle", id: "m_gb_gentle", backup: "bm_george" },
    ],
  },
};

const ALL: Style[] = GENDERS.flatMap((g) => ACCENTS.flatMap((a) => TABLE[g.value][a.value]));
export const VOICE_IDS: readonly string[] = ALL.map((s) => s.id);

/** Kokoro choices from before Chatterbox, keyed gender|accent|style, to the nearest new style. */
const OLD_STYLES: Record<string, string> = {
  "female|american|warm": "bright",
  "female|american|bright": "clear",
  "female|american|soft": "calm",
  "female|british|warm": "calm",
  "female|british|clear": "bright",
  "male|american|calm": "deep",
  "male|american|deep": "deep",
  "male|american|lively": "deep",
  "male|british|calm": "calm",
  "male|british|warm": "warm",
};

export function stylesFor(gender: Gender, accent: Accent): Style[] {
  return TABLE[gender][accent];
}

export function normalizeChoice(c: VoiceChoice): VoiceChoice {
  const styles = stylesFor(c.gender, c.accent);
  return styles.some((s) => s.value === c.style) ? c : { ...c, style: styles[0].value };
}

export function voiceId(c: VoiceChoice): string {
  const n = normalizeChoice(c);
  return stylesFor(n.gender, n.accent).find((s) => s.value === n.style)!.id;
}

export function backupVoice(id: string): string {
  return ALL.find((s) => s.id === id)?.backup ?? "af_heart";
}

export function speedValue(c: VoiceChoice): number {
  return SPEEDS.find((s) => s.value === c.speed)?.rate ?? 1;
}

export function describeVoice(c: VoiceChoice): string {
  if (c.engine === "device") return "Your device's voice";
  if (c.custom && engineOf(c) === "server") return `${c.custom.name ?? "ElevenLabs voice"} (ElevenLabs)`;
  const n = normalizeChoice(c);
  const gender = GENDERS.find((g) => g.value === n.gender)!.label;
  const accent = ACCENTS.find((a) => a.value === n.accent)!.label;
  const style = stylesFor(n.gender, n.accent).find((s) => s.value === n.style)!.label.toLowerCase();
  return c.engine === "on-device-ai" ? `${gender}, ${accent}, ${style}, on this device` : `${gender}, ${accent}, ${style}`;
}

export function isVoiceChoice(v: unknown): v is VoiceChoice {
  if (!v || typeof v !== "object") return false;
  const { gender, accent, style, speed, v: version } = v as Record<string, unknown>;
  if (version !== 2) return false;
  if (gender !== "female" && gender !== "male") return false;
  if (!ACCENTS.some((a) => a.value === accent)) return false;
  if (!SPEEDS.some((s) => s.value === speed)) return false;
  return stylesFor(gender, accent as Accent).some((s) => s.value === style);
}

/** A stored or imported voice as a current choice, rebuilt field by field: new choices as they are, old Kokoro ones moved to the nearest voice, anything else null. */
export function migrateChoice(v: unknown): VoiceChoice | null {
  if (!v || typeof v !== "object") return null;
  const engine = (v as { engine?: unknown }).engine;
  const custom = validCustom((v as { custom?: unknown }).custom);
  const chosen: Pick<VoiceChoice, "engine" | "custom"> = { ...(isVoiceEngine(engine) && engine !== "server" ? { engine } : {}), ...(custom ? { custom } : {}) };
  if (isVoiceChoice(v)) return { gender: v.gender, accent: v.accent, style: v.style, speed: v.speed, ...chosen, v: 2 };
  const { gender, accent, style, speed } = v as Record<string, unknown>;
  const moved = OLD_STYLES[`${String(gender)}|${String(accent)}|${String(style)}`];
  const pace = SPEEDS.find((s) => s.value === speed);
  if (!moved || !pace) return null;
  return { gender: gender as Gender, accent: accent as Accent, style: moved, speed: pace.value, ...chosen, v: 2 };
}

export function sampleText(name: string): string {
  return `Hi, I'm ${name}. This is how I'll sound.`;
}
