/*
 * The app's service worker: keeps the app and its basic food data on the device, so that it
 * opens and works offline (camera scanning, search and Balance included).
 *   - The app's own files are kept per version and served from the device; their names
 *     change with their content, so a new version brings new files.
 *   - The page itself comes from the network when it's there (so updates arrive), and from
 *     this version's files when it isn't (so it always matches them). So does any other of the
 *     app's files opened as a page, such as the open-source licenses (licenses.html).
 *   - The food data comes from the network when it's there, and from the device when it
 *     isn't. Each barcode file is kept once it has been used, so products looked up before can
 *     be found offline.
 *   - Anything from elsewhere (Open Food Facts, links) goes straight to the network.
 *   - A new version waits until no page of the old one is open, unless a page asks it to take
 *     over now (src/serviceWorker.ts, which offers new versions).
 * The build (scripts/serviceWorkerPlugin.ts) fills in VERSION and APP_FILES.
 */

const VERSION = "__VERSION__";
const APP_FILES = __APP_FILES__;
const DATA_FILES = ["data/meta.json", "data/generic.json"];
const APP_CACHE = `app-${VERSION}`;
const DATA_CACHE = "data";

const here = (path) => new URL(path, self.registration.scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const app = await caches.open(APP_CACHE);
    await app.addAll(APP_FILES.map(here));
    const data = await caches.open(DATA_CACHE);
    // Refreshed with each version; the app still works (online) if the data isn't there.
    await Promise.all(DATA_FILES.map((file) => data.add(here(file)).catch(() => {})));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("app-") && name !== APP_CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (path.startsWith("data/")) {
    event.respondWith(networkFirst(request, DATA_CACHE));
  } else if (request.mode === "navigate") {
    event.respondWith(page(request));
  } else {
    event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request)));
  }
});

// Messages from the app's pages (src/serviceWorker.ts):
//   has-files: whether this version has all the given files (a page's scripts and stylesheets),
//     that is, whether that page is already this version;
//   skip-waiting: take over now, instead of once no page of the older version is open.
self.addEventListener("message", (event) => {
  const message = event.data ?? {};
  if (message.type === "has-files") {
    const files = new Set(APP_FILES.map(here));
    event.ports[0]?.postMessage(Array.isArray(message.files) && message.files.every((file) => files.has(file)));
  } else if (message.type === "skip-waiting") {
    event.waitUntil(self.skipWaiting());
  }
});

/**
 * The page from the network; offline, this version's own copy: of the file asked for when it's
 * one of the app's (licenses.html), else of the app's page. (A copy of the page from the network
 * isn't kept: it may be a newer version than the files kept here.)
 */
async function page(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const app = await caches.open(APP_CACHE);
    const cached = (await app.match(request, { ignoreSearch: true })) ?? (await app.match(here("index.html")));
    if (cached) return cached;
    throw error;
  }
}

/** From the network, keeping a copy; from the device when the network fails. */
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());   // a 404 (no such file) isn't kept
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw error;
  }
}
