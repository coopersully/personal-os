// The export step supplies the version, the exact public files of this export (`files`) and the
// small critical subset installed up front (`precache`). Every other export file is cached the
// first time the page requests it. Never store anything outside `files`: authenticated documents,
// API data, OAuth callbacks, query-string variants and arbitrary assets always go to the network.
const { cacheName, files, precache } = self.__NOHMI_EXPORT__;
const assets = new Set(files);
const fetchOptions = { credentials: "omit", redirect: "error" };
// Content-hashed export chunks are read through the HTTP cache: the page registers this worker
// after `load`, so the scripts and styles it just loaded are installed without a second
// download. Unhashed shell files (offline page, manifest, icons, fonts) bypass it.
const hashed = /^\/_expo\/static\//;
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(cacheName).then((cache) =>
      cache.addAll(
        precache.map(
          (path) =>
            new Request(path, {
              ...fetchOptions,
              cache: hashed.test(path) ? "default" : "reload",
            }),
        ),
      ),
    ),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        // Earlier export shells, and the Vite PWA's Workbox caches when this worker replaced it
        // directly. Other Cache Storage entries and IndexedDB belong to the app, not the shell.
        const retired =
          (name.startsWith("nohmi-expo-shell-") && name !== cacheName) ||
          name.startsWith("workbox-");
        if (retired) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});
const storing = new Map();
async function exportFile(path, event) {
  // A tab arriving after the download started streaming may already be offline.
  // Let the previous copy reach the cache instead of issuing a second request.
  const write = storing.get(path);
  if (write) await write;
  let cache;
  try {
    cache = await caches.open(cacheName);
    const cached = await cache.match(path);
    if (cached) return cached;
  } catch {
    // An unavailable cache must not prevent a public file from loading over the network.
    cache = undefined;
  }
  const response = await fetch(new Request(path, fetchOptions));
  // Export files are content-hashed or versioned with this worker. Store only complete
  // same-origin successes, so a failed or partial response is retried on the next request.
  // Keep the worker alive for storage while the page reads the original stream immediately.
  if (cache && response.status === 200 && response.type === "basic") {
    const stored = cache
      .put(path, response.clone())
      .catch(() => {})
      .finally(() => storing.delete(path));
    storing.set(path, stored);
    event.waitUntil(stored);
  }
  return response;
}

// Concurrent tabs may need the same public chunk. Share the lookup only until it settles,
// cloning for additional readers before handing the original stream to the first caller.
const loading = new Map();
function loadExport(path, event) {
  const pending = loading.get(path);
  if (pending) return pending.then((response) => response.clone());
  const request = exportFile(path, event);
  loading.set(path, request);
  return request.finally(() => loading.delete(path));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (
    /^\/(v1|mcp|health|\.well-known|docs|about|manifesto|privacy|terms|data-use|sms|support|home-screen|open)(\/|$)/.test(
      url.pathname,
    )
  )
    return;
  if (url.searchParams.has("verifyEmail") || url.searchParams.has("resetPassword")) return;
  if (!url.search && assets.has(url.pathname)) {
    event.respondWith(loadExport(url.pathname, event));
  } else if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await (await caches.open(cacheName)).match("/offline.html");
        return offline ?? Response.error();
      }),
    );
  }
});
