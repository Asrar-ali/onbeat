import { APPEND_SCRIPT } from "./room";

/**
 * Just enough of Upstash's REST pipeline (SET with EX/EXAT/NX, GET, INCR, RPUSH, LTRIM, LRANGE,
 * EXPIRE, EXPIREAT, DEL, and EVAL of the room store's one script) to run the room store against,
 * with expiry on the caller's clock. For tests only.
 *
 * EVAL does not run Lua: the one script the store sends is recognised by its text and carried out
 * by `appendScript` below, a line-for-line copy of it in TypeScript. So the Lua itself is not
 * exercised by these tests.
 */
export function fakeUpstash(now: () => number) {
  const values = new Map<string, { value: string | string[]; until: number }>();
  const calls: string[][][] = [];

  const live = (key: string) => {
    const entry = values.get(key);
    if (entry && entry.until <= now()) {
      values.delete(key);
      return undefined;
    }
    return entry;
  };

  /** The script in room.ts, step for step. */
  function appendScript(keys: string[], argv: string[]): number {
    const raw = run(["GET", keys[0]]);
    if (typeof raw !== "string") return 0;
    const room = JSON.parse(raw) as { endedAt?: number; createdAt: number };
    if (room.endedAt !== undefined) return 0;
    if (Number(argv[5]) - room.createdAt >= Number(argv[6])) return 0;
    const seq = run(["INCR", keys[1]]) as number;
    const ev: Record<string, unknown> = { t: argv[0], at: Number(argv[1]), seq };
    if (argv[2] !== "") ev.text = argv[2];
    const json = JSON.stringify(ev);
    const target = argv[0] === "caption" ? keys[3] : argv[0] === "typing" ? keys[4] : argv[0] === "paused" ? keys[5] : null;
    if (target) run(["SET", target, json]);
    else {
      run(["RPUSH", keys[2], json]);
      run(["LTRIM", keys[2], String(-Number(argv[4])), "-1"]);
    }
    for (let i = 1; i <= 5; i++) run(["EXPIREAT", keys[i], argv[3]]);
    return seq;
  }

  function run(cmd: string[]): unknown {
    const [name, key, ...rest] = cmd;
    switch (name.toUpperCase()) {
      case "SET": {
        const nx = rest.includes("NX");
        const ex = rest.indexOf("EX");
        const exat = rest.indexOf("EXAT");
        if (nx && live(key)) return null;
        values.set(key, { value: rest[0], until: ex >= 0 ? now() + Number(rest[ex + 1]) * 1000 : exat >= 0 ? Number(rest[exat + 1]) * 1000 : Infinity });
        return "OK";
      }
      case "GET": {
        const v = live(key)?.value;
        return typeof v === "string" ? v : null;
      }
      case "INCR": {
        const entry = live(key);
        const next = Number(typeof entry?.value === "string" ? entry.value : 0) + 1;
        values.set(key, { value: String(next), until: entry?.until ?? Infinity });
        return next;
      }
      case "RPUSH": {
        const entry = live(key);
        const list = Array.isArray(entry?.value) ? entry.value : [];
        list.push(...rest);
        values.set(key, { value: list, until: entry?.until ?? Infinity });
        return list.length;
      }
      case "LTRIM": {
        const entry = live(key);
        if (entry && Array.isArray(entry.value)) {
          const start = Number(rest[0]);
          entry.value = entry.value.slice(start < 0 ? Math.max(0, entry.value.length + start) : start);
        }
        return "OK";
      }
      case "LRANGE": {
        const v = live(key)?.value;
        return Array.isArray(v) ? [...v] : [];
      }
      case "EXPIRE": {
        const entry = live(key);
        if (!entry) return 0;
        entry.until = now() + Number(rest[0]) * 1000;
        return 1;
      }
      case "EXPIREAT": {
        const entry = live(key);
        if (!entry) return 0;
        entry.until = Number(rest[0]) * 1000;
        return 1;
      }
      case "DEL":
        return [key, ...rest].reduce((n, k) => n + (values.delete(k) ? 1 : 0), 0);
      case "EVAL": {
        // EVAL script numkeys key... arg...
        const script = key;
        const numKeys = Number(rest[0]);
        if (script !== APPEND_SCRIPT) throw new Error("fake upstash: an EVAL it does not know");
        return appendScript(rest.slice(1, 1 + numKeys), rest.slice(1 + numKeys));
      }
      default:
        throw new Error(`fake upstash: ${name}`);
    }
  }

  const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const commands = JSON.parse(String(init?.body)) as string[][];
    calls.push(commands);
    return Response.json(commands.map((cmd) => ({ result: run(cmd) })));
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    calls,
    /** The keys that exist now, with when each goes (epoch ms; Infinity for never). */
    dump: () => [...values.entries()].filter(([k]) => live(k)).map(([key, v]) => ({ key, until: v.until })),
  };
}
