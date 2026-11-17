/** Turns the page's trace (src/lib/perf/trace.ts) into the stages of one wait, in ms. */
export interface Entry {
  name: string;
  at: number;
  n?: Record<string, number>;
}

export interface TurnStages {
  /** Last word to the speech detector hearing the end of the silence (the silence itself, plus any queue). */
  silenceAndQueue?: number;
  /** Silence heard to the finished line posted by the worker (reading the last piece). */
  readTail?: number;
  /** Worker's line to the screen's handler (main thread). */
  toScreen?: number;
  /** Which request answered: a new one, or one made while they spoke. */
  ask?: string;
  /** Asking to the request being built (searching notes). */
  buildNotes?: number;
  /** Built to the response headers: the network, the server and the model's first token. */
  server?: number;
  /** Headers to the first reply being handed on. */
  firstReply?: number;
  /** First reply to it being on screen. */
  paint?: number;
  /** Last word to the replies on screen: the whole wait. */
  total?: number;
}

/** One row per finished turn, from the "hear.turnEnd" entries. */
export function turnStages(log: Entry[]): TurnStages[] {
  const rows: TurnStages[] = [];
  log.forEach((e, i) => {
    if (e.name !== "hear.turnEnd" || !e.n) return;
    const next = log.slice(i + 1).findIndex((x) => x.name === "hear.turnEnd");
    const end = next < 0 ? log.length : i + 1 + next;
    const within = log.slice(i, end);
    const find = (name: string) => within.find((x) => x.name === name);
    const screen = find("screen.turnEnd");
    const ask = within.find((x) => x.name === "ask.final" || x.name === "ask.covered");
    const build = find("suggest.build");
    const built = find("suggest.built");
    const headers = find("suggest.headers");
    const update = find("suggest.update");
    const shown = within.find((x) => x.name === "screen.repliesShown");
    const row: TurnStages = {};
    if (e.n.detected) row.silenceAndQueue = e.n.detected - e.n.lastWord;
    if (e.n.detected) row.readTail = e.at - e.n.detected;
    if (screen) row.toScreen = screen.at - e.at;
    if (ask) row.ask = ask.name;
    if (build && built) row.buildNotes = built.at - build.at;
    if (built && headers) row.server = headers.at - built.at;
    if (headers && update) row.firstReply = update.at - headers.at;
    if (update && shown) row.paint = shown.at - update.at;
    if (shown) row.total = shown.at - e.n.lastWord;
    rows.push(row);
  });
  return rows;
}

/** The stages of one tap: the first "tap" at or after index `from`. */
export function tapStages(log: Entry[], from = 0) {
  const i = log.findIndex((e, k) => k >= from && e.name === "tap");
  if (i < 0) return null;
  const t = log[i].at;
  const get = (name: string) => log.slice(i).find((e) => e.name === name);
  const out: Record<string, number> = {};
  for (const name of ["voice.play", "speak.fetch", "speak.headers", "speak.bytes", "speak.decoded", "voice.clipReady", "voice.clipMissed", "voice.audioStart"]) {
    const e = get(name);
    if (e) out[name] = e.at - t;
  }
  return out;
}

export const median = (xs: (number | undefined)[]) => {
  const s = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : undefined;
};
