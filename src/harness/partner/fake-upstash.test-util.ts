/**
 * Just enough of Upstash's REST pipeline (SET, GET, INCR, RPUSH, LTRIM, LRANGE, EXPIRE, DEL) to run
 * the room store against, with expiry on the caller's clock. For tests only.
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

  function run(cmd: string[]): unknown {
    const [name, key, ...rest] = cmd;
    switch (name.toUpperCase()) {
      case "SET": {
        const nx = rest.includes("NX");
        const ex = rest.indexOf("EX");
        if (nx && live(key)) return null;
        values.set(key, { value: rest[0], until: ex >= 0 ? now() + Number(rest[ex + 1]) * 1000 : Infinity });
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
      case "DEL":
        return values.delete(key) ? 1 : 0;
      default:
        throw new Error(`fake upstash: ${name}`);
    }
  }

  const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const commands = JSON.parse(String(init?.body)) as string[][];
    calls.push(commands);
    return Response.json(commands.map((cmd) => ({ result: run(cmd) })));
  }) as typeof fetch;

  return { fetch: fetchImpl, calls };
}
