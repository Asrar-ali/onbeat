/*
 * OnBeat's app-shell service worker: after one online visit the app reloads with no network.
 *
 *  - Pages: the network first, but not for more than 3 seconds; then the page stored last time.
 *  - /_next/static files (named by content): from the cache, the network only for a file not seen yet.
 *  - Other files of this site (worklet, icons, manifest): from the cache and refreshed behind it.
 *  - The pages about OnBeat (/about, /privacy, /terms, /safety): stored when the page asks, a few seconds after
 *    it is up, with the files they load, so they open offline after the first visit to anything.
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
const NAVIGATION_TIMEOUT_MS = 3000;
/** Files of older builds stay in the static cache; past this many, the oldest go. */
const MAX_STATIC_FILES = 400;
const MAX_WARM_FILES = 200;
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
      const current = new Set([SHELL_CACHE, STATIC_CACHE]);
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
  if (hit) return forWorker(request, hit);
  const response = await fetch(request);
  event.waitUntil(keep(STATIC_CACHE, request, response));
  return response;
}

/**
 * A worker script's address carries its settings after a "#" (Next's worker bootstrap reads them from
 * location.hash), and the cache ignores that part when matching. A stored answer would arrive with the
 * address it was stored under, so every worker would start with the first one's settings: the speech
 * worker came up as the memory-search worker. A copy made here has no address of its own, so the page's
 * request address (with its own settings) is the one the worker gets.
 */
function forWorker(request, response) {
  if (request.destination !== "worker" && request.destination !== "sharedworker") return response;
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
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
