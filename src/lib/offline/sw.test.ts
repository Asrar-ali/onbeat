// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const source = readFileSync(fileURLToPath(new URL("../../../public/sw.js", import.meta.url)), "utf8");
const ORIGIN = "https://onbeat.test";

type Listener = (event: Record<string, unknown>) => void;
type FakeRequest = { url: string; method: string; mode: string; headers: Headers };

/** A response as the worker sees one from the network: same-origin, so type "basic". */
function reply(body: string, init: ResponseInit & { type?: ResponseType } = {}): Response {
  const res = new Response(body, init);
  Object.defineProperty(res, "type", { value: init.type ?? "basic" });
  return res;
}
const html = (body = "<html>app</html>") =>
  reply(body, { headers: { "content-type": "text/html", "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "credentialless" } });

const navigation = (path = "/"): FakeRequest => ({ url: ORIGIN + path, method: "GET", mode: "navigate", headers: new Headers() });
const get = (path: string, mode = "no-cors", headers: Record<string, string> = {}): FakeRequest => ({
  url: path.startsWith("http") ? path : ORIGIN + path,
  method: "GET",
  mode,
  headers: new Headers(headers),
});

/** Loads public/sw.js against a fake Cache Storage and a network the test controls. */
function startWorker(network: (request: FakeRequest) => Promise<Response> | Response) {
  const listeners: Record<string, Listener> = {};
  const store = new Map<string, Map<string, Response>>();
  const urlOf = (r: FakeRequest | string, ignoreSearch = false) => {
    const u = new URL(typeof r === "string" ? r : r.url, ORIGIN);
    if (ignoreSearch) u.search = "";
    return u.href;
  };
  const cacheOf = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const entries = store.get(name)!;
    return {
      async match(r: FakeRequest | string, opts?: { ignoreSearch?: boolean }) {
        for (const [key, res] of entries) if (urlOf(key, opts?.ignoreSearch) === urlOf(r, opts?.ignoreSearch)) return res.clone();
        return undefined;
      },
      async put(r: FakeRequest | string, res: Response) {
        const key = urlOf(r);
        entries.delete(key);
        entries.set(key, res);
      },
      async keys() {
        return [...entries.keys()].map((key) => ({ url: key }));
      },
      async delete(r: FakeRequest | string) {
        return entries.delete(urlOf(r));
      },
    };
  };
  const caches = {
    open: async (name: string) => cacheOf(name),
    keys: async () => [...store.keys()],
    delete: async (name: string) => store.delete(name),
  };
  const calls: string[] = [];
  const fetchImpl = async (request: FakeRequest | string) => {
    calls.push(urlOf(request));
    return network(typeof request === "string" ? get(request) : request);
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => (listeners[type] = listener),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
  };
  new Function("self", "caches", "fetch", source)(self, caches, fetchImpl);

  /** Sends the worker a request the way the browser does; `handled` is false when it leaves it to the network. */
  function request(req: FakeRequest) {
    let answer: Promise<Response> | undefined;
    const pending: Promise<unknown>[] = [];
    listeners.fetch({ request: req, respondWith: (p: Promise<Response>) => (answer = Promise.resolve(p)), waitUntil: (p: Promise<unknown>) => pending.push(p) });
    return { handled: answer !== undefined, response: answer!, done: () => Promise.allSettled(pending) };
  }
  async function lifecycle(type: "install" | "activate") {
    const pending: Promise<unknown>[] = [];
    listeners[type]({ waitUntil: (p: Promise<unknown>) => pending.push(p) });
    await Promise.all(pending);
  }
  async function message(data: unknown) {
    const pending: Promise<unknown>[] = [];
    listeners.message({ data, waitUntil: (p: Promise<unknown>) => pending.push(p) });
    await Promise.allSettled(pending);
  }
  const cached = async (cacheName: string, path: string) => (await caches.open(cacheName)).match(ORIGIN + path);
  return { request, lifecycle, message, caches, store, self, calls, cached };
}

const offline = () => Promise.reject(new TypeError("Failed to fetch"));

/** A request, answered and with the worker's background work finished (the copy it keeps is stored). */
async function load(sw: ReturnType<typeof startWorker>, req: FakeRequest): Promise<Response> {
  const r = sw.request(req);
  const res = await r.response;
  await r.done();
  return res;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("service worker: what it leaves alone", () => {
  it("never touches /api, whatever the method or mode", async () => {
    const sw = startWorker(() => reply("{}"));
    for (const req of [get("/api/suggest"), { ...get("/api/suggest"), method: "POST" }, get("/api/speak?warm=1", "cors"), navigation("/api/suggest")]) {
      expect(sw.request(req).handled, `${req.method} ${req.url}`).toBe(false);
    }
    expect(sw.store.size).toBe(0);
    expect(sw.calls).toEqual([]);
  });

  it("leaves other sites (the model CDN), other methods and range requests to the browser", () => {
    const sw = startWorker(() => reply("x"));
    expect(sw.request(get("https://huggingface.co/onnx-community/model.onnx")).handled).toBe(false);
    expect(sw.request({ ...get("/_next/static/a.js"), method: "POST" }).handled).toBe(false);
    expect(sw.request(get("/_next/static/media/v.woff2", "cors", { range: "bytes=0-9" })).handled).toBe(false);
    expect(sw.request(get("/sw.js")).handled).toBe(false);
    expect(sw.request(get("/")).handled).toBe(false);
  });
});

describe("service worker: pages", () => {
  it("serves the network's page and keeps a copy with its headers, so cross-origin isolation survives", async () => {
    const sw = startWorker(() => html("<html>v1</html>"));
    const r = sw.request(navigation("/"));
    expect(r.handled).toBe(true);
    const res = await r.response;
    expect(await res.text()).toBe("<html>v1</html>");
    await r.done();
    const copy = (await sw.cached("onbeat-shell-v1", "/"))!;
    expect(await copy.text()).toBe("<html>v1</html>");
    expect(copy.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(copy.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
  });

  it("falls back to the stored page when the network fails", async () => {
    let up = true;
    const sw = startWorker(() => (up ? html() : offline()));
    await load(sw, navigation("/"));
    up = false;
    const res = await sw.request(navigation("/")).response;
    expect(await res.text()).toBe("<html>app</html>");
    expect(res.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
    // Any other address in the app gets the same page, with or without a query.
    expect(await (await sw.request(navigation("/?from=home")).response).text()).toBe("<html>app</html>");
    expect(await (await sw.request(navigation("/somewhere")).response).text()).toBe("<html>app</html>");
  });

  it("waits 3 seconds for the network, then shows the stored page", async () => {
    vi.useFakeTimers();
    let slow = false;
    const sw = startWorker(() => (slow ? new Promise<Response>(() => {}) : html("<html>old</html>")));
    await load(sw, navigation("/"));
    slow = true;
    const r = sw.request(navigation("/"));
    let shown: string | undefined;
    void r.response.then(async (res) => (shown = await res.text()));
    await vi.advanceTimersByTimeAsync(2999);
    expect(shown).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(shown).toBe("<html>old</html>");
  });

  it("still stores a page that arrives after the timeout, for next time", async () => {
    vi.useFakeTimers();
    let release!: (res: Response) => void;
    const sw = startWorker((): Promise<Response> => new Promise((resolve) => (release = resolve)));
    const r = sw.request(navigation("/"));
    let shown: Response | undefined;
    void r.response.then((res) => (shown = res));
    await vi.advanceTimersByTimeAsync(3000);
    // Nothing stored yet, so the browser gets an error; the late page is kept.
    expect(shown?.type).toBe("error");
    release(html("<html>late</html>"));
    await r.done();
    expect(await (await sw.cached("onbeat-shell-v1", "/"))!.text()).toBe("<html>late</html>");
  });

  it("shows the stored page instead of a server error, and the error when there is none", async () => {
    let down = false;
    const sw = startWorker(() => (down ? reply("unavailable", { status: 503 }) : html("<html>ok</html>")));
    expect((await load(sw, navigation("/"))).status).toBe(200);
    down = true;
    expect(await (await sw.request(navigation("/")).response).text()).toBe("<html>ok</html>");
    sw.store.clear();
    expect((await sw.request(navigation("/")).response).status).toBe(503);
  });

  it("does not store errors, redirects or other sites' pages", async () => {
    const sw = startWorker((req) => {
      if (req.url.endsWith("/missing")) return reply("nope", { status: 404 });
      if (req.url.endsWith("/moved")) {
        const res = html();
        Object.defineProperty(res, "redirected", { value: true });
        return res;
      }
      return html();
    });
    for (const path of ["/missing", "/moved"]) await load(sw, navigation(path));
    const shell = await sw.caches.open("onbeat-shell-v1");
    expect(await shell.keys()).toEqual([]);
  });

  it("errors, rather than hanging, when offline with nothing stored", async () => {
    const sw = startWorker(offline);
    const res = await sw.request(navigation("/")).response;
    expect(res.type).toBe("error");
  });
});

describe("service worker: static files", () => {
  beforeEach(() => vi.useRealTimers());

  it("serves /_next/static files from the cache first", async () => {
    const sw = startWorker(() => reply("console.log(1)", { headers: { "content-type": "text/javascript" } }));
    expect(await (await load(sw, get("/_next/static/chunks/app-1a2b.js"))).text()).toBe("console.log(1)");
    expect(sw.calls).toHaveLength(1);
    const again = sw.request(get("/_next/static/chunks/app-1a2b.js"));
    expect(await (await again.response).text()).toBe("console.log(1)");
    expect(sw.calls).toHaveLength(1);
  });

  it("keeps working for those files with the network off", async () => {
    let up = true;
    const sw = startWorker(() => (up ? reply("body{}") : offline()));
    await load(sw, get("/_next/static/css/a.css"));
    up = false;
    expect(await (await sw.request(get("/_next/static/css/a.css")).response).text()).toBe("body{}");
    expect((await sw.request(get("/_next/static/css/never-seen.css")).response.catch((e: unknown) => e)) instanceof TypeError).toBe(true);
  });

  it("does not store failures or partial content", async () => {
    const sw = startWorker((req) => (req.url.includes("part") ? reply("x", { status: 206 }) : reply("gone", { status: 404 })));
    for (const path of ["/_next/static/missing.js", "/_next/static/part.js"]) await load(sw, get(path));
    expect(await (await sw.caches.open("onbeat-static-v1")).keys()).toEqual([]);
  });

  it("serves other files of the site (worklet, icons) from the cache and refreshes them in the background", async () => {
    let version = 1;
    const sw = startWorker(() => reply(`worklet v${version}`));
    expect(await (await load(sw, get("/hearing/capture-processor.js"))).text()).toBe("worklet v1");
    version = 2;
    expect(await (await load(sw, get("/hearing/capture-processor.js"))).text()).toBe("worklet v1");
    expect(await (await sw.cached("onbeat-static-v1", "/hearing/capture-processor.js"))!.text()).toBe("worklet v2");
    for (const path of ["/icon.svg", "/favicon.ico", "/manifest.webmanifest"]) expect(sw.request(get(path)).handled, path).toBe(true);
  });

  it("keeps at most 400 files, dropping the oldest", async () => {
    const sw = startWorker((req) => reply(req.url));
    for (let i = 0; i < 405; i++) await load(sw, get(`/_next/static/chunks/c${i}.js`));
    const names = (await (await sw.caches.open("onbeat-static-v1")).keys()).map((k) => k.url);
    expect(names).toHaveLength(400);
    expect(names).not.toContain(`${ORIGIN}/_next/static/chunks/c0.js`);
    expect(names).toContain(`${ORIGIN}/_next/static/chunks/c404.js`);
  });
});

describe("service worker: warming the first visit", () => {
  it("stores the page and the files it loaded before the worker took over, once", async () => {
    const sw = startWorker((req) => (req.url === ORIGIN + "/" ? html() : reply(`file ${req.url}`)));
    const urls = [
      `${ORIGIN}/_next/static/chunks/main.js`,
      `${ORIGIN}/_next/static/media/font.woff2`,
      `${ORIGIN}/hearing/capture-processor.js`,
      `${ORIGIN}/api/suggest`,
      "https://huggingface.co/model.onnx",
      `${ORIGIN}/sw.js`,
      "not a url at all",
    ];
    await sw.message({ type: "warm", page: "/", assets: urls });
    expect((await sw.cached("onbeat-shell-v1", "/"))?.status).toBe(200);
    expect(await (await sw.cached("onbeat-static-v1", "/_next/static/chunks/main.js"))!.text()).toContain("main.js");
    expect(await sw.cached("onbeat-static-v1", "/_next/static/media/font.woff2")).toBeDefined();
    expect(await sw.cached("onbeat-static-v1", "/hearing/capture-processor.js")).toBeDefined();
    expect(await sw.cached("onbeat-static-v1", "/api/suggest")).toBeUndefined();
    expect(sw.calls.sort()).toEqual([ORIGIN + "/", ORIGIN + "/_next/static/chunks/main.js", ORIGIN + "/_next/static/media/font.woff2", ORIGIN + "/hearing/capture-processor.js"].sort());
    // A second visit fetches nothing it already has.
    sw.calls.length = 0;
    await sw.message({ type: "warm", page: "/", assets: urls });
    expect(sw.calls).toEqual([]);
  });

  it("ignores messages it does not know", async () => {
    const sw = startWorker(() => reply("x"));
    await sw.message({ type: "something-else" });
    await sw.message("hello");
    await sw.message(null);
    await sw.message({ type: "warm", page: 5, assets: "nope" });
    expect(sw.calls).toEqual([]);
  });
});

describe("service worker: versions", () => {
  it("takes over at once and deletes caches from other versions on activate, only its own kind", async () => {
    const sw = startWorker(() => reply("x"));
    for (const name of ["onbeat-shell-v0", "onbeat-static-v0", "onbeat-shell-v1", "onbeat-static-v1", "transformers-cache", "other-app"]) await sw.caches.open(name);
    await sw.lifecycle("install");
    expect(sw.self.skipWaiting).toHaveBeenCalled();
    await sw.lifecycle("activate");
    expect([...sw.store.keys()].sort()).toEqual(["onbeat-shell-v1", "onbeat-static-v1", "other-app", "transformers-cache"]);
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });
});

describe("service worker: screens that load on demand", () => {
  beforeEach(() => vi.useRealTimers());
  const js = (body: string) => reply(body, { headers: { "content-type": "text/javascript" } });
  const main = ORIGIN + "/_next/static/chunks/main-aa.js";
  const files: Record<string, string> = {
    // The main file names the file of each lazy import; the Ask file names a file of its own in turn.
    "/_next/static/chunks/main-aa.js": 's.l("static/chunks/ask-bb.js");s.l("static/chunks/ledger-cc.js")',
    "/_next/static/chunks/ask-bb.js": 'load("static/chunks/deep-dd.js")',
    "/_next/static/chunks/ledger-cc.js": "ledger",
    "/_next/static/chunks/deep-dd.js": "deep",
    // A script left in the cache by an older build, naming a file this build does not have.
    "/_next/static/chunks/old-zz.js": 's.l("static/chunks/gone-ee.js")',
  };
  const serve = (req: FakeRequest) => (files[new URL(req.url).pathname] ? js(files[new URL(req.url).pathname]) : reply("nope", { status: 404 }));

  it("finds the files a lazy import needs inside the scripts the page loaded, stores them, and so they open offline", async () => {
    let up = true;
    const sw = startWorker((req) => (up ? serve(req) : offline()));
    await sw.lifecycle("install");
    await load(sw, get("/_next/static/chunks/main-aa.js"));
    expect(sw.calls).toHaveLength(1);

    await sw.message({ type: "lazy", assets: [main] });
    for (const name of ["ask-bb", "ledger-cc", "deep-dd"]) expect(await sw.cached("onbeat-static-v1", `/_next/static/chunks/${name}.js`), name).toBeDefined();
    up = false;
    expect(await (await sw.request(get("/_next/static/chunks/deep-dd.js")).response).text()).toBe("deep");
  });

  it("fetches nothing unless asked or told which scripts, nothing already stored, and is not stopped by a file that fails", async () => {
    const sw = startWorker((req) => (req.url.endsWith("ledger-cc.js") ? reply("gone", { status: 503 }) : serve(req)));
    await load(sw, get("/_next/static/chunks/main-aa.js"));
    await sw.message({ type: "lazy" });
    expect(sw.calls).toEqual([main]);
    await sw.message({ type: "lazy", assets: [main] });
    await sw.message({ type: "lazy", assets: [main] });
    expect(sw.calls.filter((c) => c.endsWith("ask-bb.js"))).toHaveLength(1);
    expect(await sw.cached("onbeat-static-v1", "/_next/static/chunks/ask-bb.js")).toBeDefined();
    expect(await sw.cached("onbeat-static-v1", "/_next/static/chunks/ledger-cc.js")).toBeUndefined();
  });

  it("does not follow names in scripts the page did not load (an older build's), and does not ask again for a name that was not there", async () => {
    const sw = startWorker(serve);
    await load(sw, get("/_next/static/chunks/main-aa.js"));
    await load(sw, get("/_next/static/chunks/old-zz.js"));
    await sw.message({ type: "lazy", assets: [main] });
    expect(sw.calls.some((c) => c.endsWith("gone-ee.js"))).toBe(false);

    // A name that is not there is asked for once, then remembered.
    files["/_next/static/chunks/main-aa.js"] += ';s.l("static/chunks/nothing-ff.js")';
    sw.store.get("onbeat-static-v1")!.delete(main);
    await load(sw, get("/_next/static/chunks/main-aa.js"));
    await sw.message({ type: "lazy", assets: [main] });
    await sw.message({ type: "lazy", assets: [main] });
    expect(sw.calls.filter((c) => c.endsWith("nothing-ff.js"))).toHaveLength(1);
    files["/_next/static/chunks/main-aa.js"] = files["/_next/static/chunks/main-aa.js"].replace(';s.l("static/chunks/nothing-ff.js")', "");
  });
});

describe("service worker: the pages about OnBeat", () => {
  const LEGAL = ["/about", "/privacy", "/terms", "/safety"];
  const page = (name: string) =>
    html(`<html><head><link rel="stylesheet" href="/_next/static/css/site.css"><script src="/_next/static/chunks/${name}.js"></script></head><body>${name}</body></html>`);

  it("stores them when the page asks, not when it installs, with the files they need, so they open offline after the first visit", async () => {
    let up = true;
    const sw = startWorker((req) => {
      if (!up) return offline();
      const path = new URL(req.url).pathname;
      return LEGAL.includes(path) ? page(path.slice(1)) : reply(`file ${path}`);
    });
    await sw.lifecycle("install");
    expect(sw.calls).toEqual([]);
    await sw.message({ type: "precache" });
    for (const path of LEGAL) expect(await (await sw.cached("onbeat-shell-v1", path))!.text()).toContain(path.slice(1));
    expect(await sw.cached("onbeat-static-v1", "/_next/static/css/site.css")).toBeDefined();
    expect(await sw.cached("onbeat-static-v1", "/_next/static/chunks/privacy.js")).toBeDefined();

    up = false;
    for (const path of LEGAL) {
      const res = await sw.request(navigation(path)).response;
      expect(await res.text(), path).toContain(path.slice(1));
    }
    expect(await (await sw.cached("onbeat-static-v1", "/_next/static/css/site.css"))!.text()).toBe("file /_next/static/css/site.css");
  });

  it("fetches only the pages about OnBeat, none from /api, and is not stopped by one that fails", async () => {
    const sw = startWorker((req) => (req.url.endsWith("/terms") ? reply("gone", { status: 404 }) : req.url.endsWith("/safety") ? offline() : page("x")));
    await sw.message({ type: "precache" });
    expect(sw.calls.filter((c) => !c.includes("/_next/static/")).sort()).toEqual(LEGAL.map((p) => ORIGIN + p).sort());
    expect(await sw.cached("onbeat-shell-v1", "/about")).toBeDefined();
    expect(await sw.cached("onbeat-shell-v1", "/privacy")).toBeDefined();
    // A 404 is not kept as a page.
    expect(await sw.cached("onbeat-shell-v1", "/terms")).toBeUndefined();
    expect(await sw.cached("onbeat-shell-v1", "/safety")).toBeUndefined();
  });
});
