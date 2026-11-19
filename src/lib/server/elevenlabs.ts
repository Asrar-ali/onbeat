/**
 * ElevenLabs voices, server side only. The operator's ELEVENLABS_API_KEY never leaves the server and is
 * only ever sent in a header. Nothing here logs; a failure returns null so the caller falls back quietly.
 */
type Env = Record<string, string | undefined>;

const BASE = "https://api.elevenlabs.io";
/** The low-latency model (Flash v2.5). ELEVENLABS_MODEL overrides it. */
const DEFAULT_MODEL = "eleven_flash_v2_5";
/** Small clips: Opus (Ogg) when the browser asked for Opus, else MP3. The browser decodes both like the voice server's clips. */
const OUTPUT_FORMATS = {
  opus: { param: "opus_48000_32", type: "audio/ogg" },
  mp3: { param: "mp3_44100_64", type: "audio/mpeg" },
} as const;
const TIMEOUT_MS = 25_000;
const LIST_TIMEOUT_MS = 8000;
const CACHE_MS = 10 * 60_000;
const FAILURE_CACHE_MS = 60_000;

export const ELEVEN_PREFIX = "eleven:";

/** On when the key is set, the switch is not thrown and private mode (nothing leaves the person's network) is off. */
export function elevenLabsOn(env: Env = process.env): boolean {
  return (
    Boolean(env.ELEVENLABS_API_KEY) &&
    env.ELEVENLABS_DISABLED !== "1" &&
    env.ROUTER_PRIVATE_MODE !== "1"
  );
}

/** The OnBeat voice server (Modal) is set up. Then OnBeat voices are spoken by it, never by a stand-in. */
export function voiceServerSet(env: Env = process.env): boolean {
  return Boolean(env.MODAL_SPEAK_URL && env.MODAL_TOKEN_ID && env.MODAL_TOKEN_SECRET);
}

/**
 * The operator opted in (ELEVENLABS_STAND_IN=1), ElevenLabs is on and there is no OnBeat voice server: an OnBeat voice
 * is then spoken by a stock ElevenLabs voice. This is a setting only; see `standInActive` for whether a voice is there to speak.
 */
export function standInEnabled(env: Env = process.env): boolean {
  return env.ELEVENLABS_STAND_IN === "1" && elevenLabsOn(env) && !voiceServerSet(env);
}

/** The ElevenLabs voice id in a `voice` string from the app, or null. Only plain ids pass, as the id goes into a URL path. */
export function elevenVoiceId(voice: unknown): string | null {
  if (typeof voice !== "string" || !voice.startsWith(ELEVEN_PREFIX))
    return null;
  const id = voice.slice(ELEVEN_PREFIX.length);
  return /^[A-Za-z0-9]{8,64}$/.test(id) ? id : null;
}

/** A streamed MP3 for one line, or null when ElevenLabs is off, errors or does not answer. */
export async function streamSpeech(opts: {
  voiceId: string;
  text: string;
  speed: number;
  /** What the browser asked for; only "opus" changes the output. */ format?: string;
  signal?: AbortSignal;
  env?: Env;
  fetchImpl?: typeof fetch;
}): Promise<Response | null> {
  const env = opts.env ?? process.env;
  if (!elevenLabsOn(env)) return null;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const out = OUTPUT_FORMATS[opts.format === "opus" ? "opus" : "mp3"];
  try {
    const signal = AbortSignal.any([
      ...(opts.signal ? [opts.signal] : []),
      AbortSignal.timeout(TIMEOUT_MS),
    ]);
    const res = await fetchImpl(
      `${BASE}/v1/text-to-speech/${opts.voiceId}/stream?output_format=${out.param}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": env.ELEVENLABS_API_KEY!,
          "content-type": "application/json",
          accept: out.type,
        },
        body: JSON.stringify({
          text: opts.text,
          model_id: env.ELEVENLABS_MODEL || DEFAULT_MODEL,
          voice_settings: { speed: opts.speed },
        }),
        signal,
      },
    );
    if (!res.ok || !res.body) return null;
    return new Response(res.body, {
      status: 200,
      headers: { "content-type": out.type, "cache-control": "no-store" },
    });
  } catch {
    return null;
  }
}

export interface ElevenVoice {
  id: string;
  name: string;
  /** ElevenLabs' category: "cloned", "professional", "premade", "generated", ... */
  category: string;
  /** From ElevenLabs' labels, when it gives them: "female", "male"; "american", "british", ... */
  gender?: string;
  accent?: string;
}

/** The only category offered by default. Professional (a Professional Voice Clone of a real person), cloned and generated voices are offered only when named in ELEVENLABS_VOICE_IDS. */
const STOCK = new Set(["premade"]);

/** The ids in ELEVENLABS_VOICE_IDS (comma-separated): the operator's explicit allow-list. */
function allowedIds(env: Env): Set<string> {
  return new Set(
    (env.ELEVENLABS_VOICE_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

let cache: { at: number; voices: ElevenVoice[] | null } | null = null;
let inFlight: Promise<ElevenVoice[] | null> | null = null;
/** For tests. */
export function resetVoiceCache(): void {
  cache = null;
  inFlight = null;
}

async function fetchAccountVoices(
  env: Env,
  fetchImpl: typeof fetch,
): Promise<ElevenVoice[] | null> {
  try {
    const res = await fetchImpl(`${BASE}/v2/voices?page_size=100`, {
      headers: { "xi-api-key": env.ELEVENLABS_API_KEY! },
      signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      voices?: { voice_id?: unknown; name?: unknown; category?: unknown; labels?: { gender?: unknown; accent?: unknown } | null }[];
    };
    const voices: ElevenVoice[] = [];
    for (const v of data.voices ?? []) {
      if (
        typeof v.voice_id !== "string" ||
        !elevenVoiceId(ELEVEN_PREFIX + v.voice_id) ||
        typeof v.name !== "string"
      )
        continue;
      voices.push({
        id: v.voice_id,
        name: v.name.slice(0, 80),
        category: typeof v.category === "string" ? v.category : "other",
        ...(typeof v.labels?.gender === "string" ? { gender: v.labels.gender } : {}),
        ...(typeof v.labels?.accent === "string" ? { accent: v.labels.accent } : {}),
      });
    }
    return voices;
  } catch {
    return null;
  }
}

/**
 * The voices this deployment serves: the account's premade voices plus any voice named in
 * ELEVENLABS_VOICE_IDS (professional, cloned or generated). The account's list is cached for 10 minutes, a failure for 1 minute, and callers
 * at the same moment share one request. Null when off or ElevenLabs does not answer.
 */
export async function listVoices(
  opts: { env?: Env; fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<ElevenVoice[] | null> {
  const env = opts.env ?? process.env;
  if (!elevenLabsOn(env)) return null;
  const now = (opts.now ?? Date.now)();
  let all: ElevenVoice[] | null;
  if (cache && now - cache.at < (cache.voices ? CACHE_MS : FAILURE_CACHE_MS))
    all = cache.voices;
  else {
    inFlight ??= fetchAccountVoices(env, opts.fetchImpl ?? fetch).finally(
      () => {
        inFlight = null;
      },
    );
    all = await inFlight;
    cache = { at: now, voices: all };
  }
  if (!all) return null;
  const allowed = allowedIds(env);
  return all.filter((v) => STOCK.has(v.category) || allowed.has(v.id));
}

/** True when `id` is one of the voices listVoices serves. A voice that is not, a cloned one nobody allow-listed, is never spoken. */
export async function isServedVoice(
  id: string,
  opts: { env?: Env; fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<boolean> {
  const voices = await listVoices(opts);
  return Boolean(voices?.some((v) => v.id === id));
}

/**
 * The ElevenLabs voice that stands in for an OnBeat voice ("f_us_bright", "m_gb_calm") when the OnBeat voice
 * server is not set up: ELEVENLABS_DEFAULT_VOICE_FEMALE or _MALE when named (and served), else the first stock
 * voice of the same gender, preferring the same accent (Canadian takes American). Null when none is served.
 */
export async function standInVoice(
  onBeatVoice: string,
  opts: { env?: Env; fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<string | null> {
  const female = onBeatVoice.startsWith("f_");
  if (!female && !onBeatVoice.startsWith("m_")) return null;
  const env = opts.env ?? process.env;
  const voices = await listVoices(opts);
  if (!voices) return null;
  const named = (female ? env.ELEVENLABS_DEFAULT_VOICE_FEMALE : env.ELEVENLABS_DEFAULT_VOICE_MALE)?.trim();
  if (named && voices.some((v) => v.id === named)) return named;
  const gender = female ? "female" : "male";
  const accent = onBeatVoice.slice(2, 4) === "gb" ? "british" : "american";
  const same = voices.filter((v) => v.category === "premade" && v.gender === gender);
  return (same.find((v) => v.accent === accent) ?? same[0])?.id ?? null;
}

/**
 * True when an OnBeat voice will really be spoken by ElevenLabs on this deployment: the stand-in is enabled and the account
 * serves a voice for at least one gender. This is the fact the app tells people; it is a yes or no and leaks no key or id.
 */
export async function standInActive(
  opts: { env?: Env; fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<boolean> {
  if (!standInEnabled(opts.env ?? process.env)) return false;
  return Boolean((await standInVoice("f_us_bright", opts)) ?? (await standInVoice("m_us_calm", opts)));
}
