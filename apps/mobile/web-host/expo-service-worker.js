// The export step supplies the version, the exact public files of this export (`files`) and the
// small critical subset installed up front (`precache`). Every other export file is cached the
// first time the page requests it. Never store anything outside `files`: authenticated documents,
// API data, OAuth callbacks, query-string variants and arbitrary assets always go to the network.
const { cacheName, files, precache } = self.__NOHMI_EXPORT__;
const assets = new Set(files);
const fetchOptions = { credentials: "omit", redirect: "error" };
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.addAll(
          precache.map((path) => new Request(path, { ...fetchOptions, cache: "reload" })),
        ),
      ),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("nohmi-expo-shell-") && name !== cacheName) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});
async function exportFile(path) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(path);
  if (cached) return cached;
  const response = await fetch(new Request(path, fetchOptions));
  // Export files are content-hashed or versioned with this worker. Store only complete
  // same-origin successes, so a failed or partial response is retried on the next request.
  if (response.status === 200 && response.type === "basic")
    await cache.put(path, response.clone()).catch(() => {});
  return response;
}
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (
    /^\/(v1|mcp|health|\.well-known|docs|about|manifesto|privacy|terms|data-use|sms|support)(\/|$)/.test(
      url.pathname,
    )
  )
    return;
  if (url.searchParams.has("verifyEmail") || url.searchParams.has("resetPassword")) return;
  if (!url.search && assets.has(url.pathname)) {
    event.respondWith(exportFile(url.pathname));
  } else if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await (await caches.open(cacheName)).match("/offline.html");
        return offline ?? Response.error();
      }),
    );
  }
});
