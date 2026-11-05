/*
 * OnBeat's app-shell service worker: after one online visit the app reloads with no network.
 *
 *  - Pages: the network first, but not for more than 3 seconds; then the page stored last time.
 *  - /_next/static files (named by content): from the cache, the network only for a file not seen yet.
 *  - Other files of this site (worklet, icons, manifest): from the cache and refreshed behind it.
 *  - The pages about OnBeat (/about, /privacy, /terms, /safety): stored when the page asks, a few seconds after
 *    it is up, with the files they load, so they open offline after the first visit to anything.
 *  - The screens that load only when opened (Ask OnBeat): stored when the page asks, later still. Their files are named
 *    inside the files already stored ("static/chunks/<name>.js"), so the worker finds them there and fetches what is missing.
 *  - /api, other sites (the model downloads, which transformers.js caches itself), and anything
 *    that isn't a plain GET: never touched, never stored.
 *
 * Stored responses keep their headers, so the cross-origin isolation headers still apply to a
 * page served from the cache. Bump VERSION to drop everything stored by an older worker.
 */
"use strict";

const VERSION = "v1";
const PREFIX = "onbeat-";
const SHELL_CACHE = PREFIX + "shell-" + VERSION;
const STATIC_CACHE = PREFIX + "static-" + VERSION;
/** Small notes to itself that outlive the worker (which files are known not to exist). */
const META_CACHE = PREFIX + "meta-" + VERSION;
const MISSING_KEY = "/__onbeat-missing-chunks";
const MAX_MISSING = 100;
const NAVIGATION_TIMEOUT_MS = 3000;
/** Files of older builds stay in the static cache; past this many, the oldest go. */
const MAX_STATIC_FILES = 400;
const MAX_WARM_FILES = 200;
/** A file of the app named inside another one, as the bundler writes the files a lazy import needs. */
const CHUNK_REFERENCE = /static\/chunks\/[A-Za-z0-9_~.-]+\.js/g;
/** Files found inside files found: a lazy screen may load more than one level of them. */
const MAX_CHUNK_ROUNDS = 3;
/** Public pages with no session and nothing personal in them: kept ready from the first visit. */
const PRECACHE_PAGES = ["/about", "/privacy", "/terms", "/safety"];
/** The files a stored page asks for, as they appear in its HTML. */
const PAGE_ASSET = /(?:href|src)="(\/_next\/static\/[^"]+)"/g;
const STATIC_FILE = /\.(?:js|mjs|css|woff2?|ttf|otf|svg|png|jpe?g|gif|webp|avif|ico|webmanifest|wasm)$/i;
/** Vary headers on a stored response must not stop it matching. */
const MATCH = { ignoreVary: true };

self.addEventListener("install", () => {
  // The new worker serves from its first moment; stored files are named by content, so old pages still work.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const current = new Set([SHELL_CACHE, STATIC_CACHE, META_CACHE]);
      // Only OnBeat's own caches: transformers.js keeps the downloaded models in caches of its own.
      for (const name of await caches.keys()) if (name.startsWith(PREFIX) && !current.has(name)) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;

  if (request.mode === "navigate") event.respondWith(page(event));
  else if (url.pathname.startsWith("/_next/static/")) event.respondWith(cacheFirst(event));
  else if (STATIC_FILE.test(url.pathname)) event.respondWith(cacheThenRefresh(event));
});

// The first visit loads the page before this worker controls it, so the page lists what it loaded.
self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "warm") event.waitUntil(warm(data.page, data.assets));
  // Asked for by the page a few seconds after it is up, so the first visit’s own downloads are not slowed or counted against.
  if (data && data.type === "precache") event.waitUntil(precachePages());
  if (data && data.type === "lazy") event.waitUntil(warmLazyChunks(data.assets));
});

/** Only whole, plain answers are worth keeping: not errors, partial content, redirects or other sites' files. */
function storable(response) {
  return response.status === 200 && response.type === "basic" && !response.redirected;
}

async function put(cacheName, request, response) {
  const cache = await caches.open(cacheName);
  await cache.put(request, response);
  if (cacheName !== STATIC_CACHE) return;
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_STATIC_FILES; i++) await cache.delete(keys[i]);
}

/** Stores a copy of `response` without spoiling the one that goes to the page. */
function keep(cacheName, request, response) {
  return storable(response) ? put(cacheName, request, response.clone()) : Promise.resolve();
}

function timeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error) => (clearTimeout(timer), reject(error)),
    );
  });
}

async function storedPage(request) {
  const cache = await caches.open(SHELL_CACHE);
  // One page, whatever the address: a query string or another path gets the app too.
  return (await cache.match(request, { ...MATCH, ignoreSearch: true })) || (await cache.match("/", MATCH));
}

async function page(event) {
  const request = event.request;
  const network = fetch(request);
  // An answer that comes after the wait still becomes the stored page. Registered before the race
  // below, so the copy is made before the page starts reading the response.
  event.waitUntil(network.then((response) => keep(SHELL_CACHE, request, response), () => {}));
  try {
    const response = await timeout(network, NAVIGATION_TIMEOUT_MS);
    // A server error is no better than no network when there is a stored page to show.
    return response.status < 500 ? response : (await storedPage(request)) || response;
  } catch {
    return (await storedPage(request)) || Response.error();
  }
}

async function cacheFirst(event) {
  const request = event.request;
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request, MATCH);
  if (hit) return hit;
  const response = await fetch(request);
  event.waitUntil(keep(STATIC_CACHE, request, response));
  return response;
}

async function cacheThenRefresh(event) {
  const request = event.request;
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request, MATCH);
  const fresh = fetch(request).then((response) => keep(STATIC_CACHE, request, response).then(() => response));
  if (!hit) return fresh;
  event.waitUntil(fresh.catch(() => {}));
  return hit;
}

/** Fetches (from the browser's own cache where it can) what is not stored yet. */
async function warm(pageUrl, assets) {
  const origin = self.location.origin;
  const wanted = [];
  const add = (cacheName, raw, isWanted) => {
    if (typeof raw !== "string") return;
    let url;
    try {
      url = new URL(raw, origin);
    } catch {
      return;
    }
    if (url.origin === origin && !url.pathname.startsWith("/api/") && url.pathname !== "/sw.js" && isWanted(url)) wanted.push([cacheName, url.href]);
  };
  add(SHELL_CACHE, pageUrl, () => true);
  if (Array.isArray(assets)) {
    for (const raw of assets.slice(0, MAX_WARM_FILES)) {
      add(STATIC_CACHE, raw, (url) => url.pathname.startsWith("/_next/static/") || STATIC_FILE.test(url.pathname));
    }
  }
  await Promise.allSettled(
    wanted.map(async ([cacheName, href]) => {
      const cache = await caches.open(cacheName);
      if (await cache.match(href, MATCH)) return;
      const response = await fetch(href);
      await keep(cacheName, href, response);
    }),
  );
}

/** Stores the pages about OnBeat and the files they load. A page that can't be fetched now is stored when it is next visited; installing never fails over it. */
async function precachePages() {
  await Promise.allSettled(
    PRECACHE_PAGES.map(async (path) => {
      const href = new URL(path, self.location.origin).href;
      const response = await fetch(href);
      if (!storable(response)) return;
      const html = await response.clone().text();
      await put(SHELL_CACHE, href, response);
      const files = [...html.matchAll(PAGE_ASSET)].map((m) => new URL(m[1], self.location.origin).href).slice(0, MAX_WARM_FILES);
      await Promise.allSettled(
        files.map(async (file) => {
          const cache = await caches.open(STATIC_CACHE);
          if (await cache.match(file, MATCH)) return;
          await keep(STATIC_CACHE, file, await fetch(file));
        }),
      );
    }),
  );
}

/** Files that answered "not there" (a name left in a script from another build): not asked for again. */
async function missingChunks() {
  try {
    const hit = await (await caches.open(META_CACHE)).match(MISSING_KEY);
    return new Set(hit ? await hit.json() : []);
  } catch {
    return new Set();
  }
}

async function rememberMissing(set) {
  const cache = await caches.open(META_CACHE);
  await cache.put(MISSING_KEY, new Response(JSON.stringify([...set].slice(-MAX_MISSING)), { headers: { "content-type": "application/json" } }));
}

/**
 * Stores the files that screens loaded on demand will need. The scripts this page loaded (`assets`, from the page) name
 * them (a lazy import is a list of file names in the file that makes it), so the worker reads those scripts and fetches
 * the names not stored yet, then reads what it fetched, a few rounds deep. Scripts left over from older builds are not
 * read, and a name that answered "not there" is remembered. Anything that can't be fetched now is stored when first used online.
 */
async function warmLazyChunks(assets) {
  if (!Array.isArray(assets)) return;
  const origin = self.location.origin;
  const cache = await caches.open(STATIC_CACHE);
  const missing = await missingChunks();
  let toRead = assets
    .slice(0, MAX_WARM_FILES)
    .filter((raw) => typeof raw === "string")
    .map((raw) => new URL(raw, origin))
    .filter((url) => url.origin === origin && url.pathname.startsWith("/_next/static/") && url.pathname.endsWith(".js"))
    .map((url) => url.href);
  const read = new Set();
  let learned = false;
  for (let round = 0; round < MAX_CHUNK_ROUNDS && toRead.length > 0; round++) {
    const wanted = new Set();
    for (const href of toRead) {
      if (read.has(href)) continue;
      read.add(href);
      const stored = await cache.match(href, MATCH);
      if (!stored) continue;
      for (const name of (await stored.text()).match(CHUNK_REFERENCE) || []) {
        const file = new URL("/_next/" + name, origin).href;
        if (!missing.has(file) && !(await cache.match(file, MATCH))) wanted.add(file);
      }
    }
    const fetched = [];
    await Promise.allSettled(
      [...wanted].slice(0, MAX_WARM_FILES).map(async (href) => {
        const response = await fetch(href);
        if (response.status === 404) {
          missing.add(href);
          learned = true;
        } else if (storable(response)) {
          await keep(STATIC_CACHE, href, response);
          fetched.push(href);
        }
      }),
    );
    toRead = fetched;
  }
  if (learned) await rememberMissing(missing).catch(() => {});
}
