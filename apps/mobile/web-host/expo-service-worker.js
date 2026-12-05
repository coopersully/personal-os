// The export step supplies the version and exact public files. Never store responses to runtime
// requests, including authenticated documents, API data, OAuth callbacks or arbitrary assets.
const { cacheName, files } = self.__NOHMI_EXPORT__;
const assets = new Set(files);
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.addAll(
          files.map(
            (path) =>
              new Request(path, { credentials: "omit", redirect: "error", cache: "reload" }),
          ),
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
    event.respondWith(
      caches
        .open(cacheName)
        .then(async (cache) => (await cache.match(url.pathname)) ?? fetch(request)),
    );
  } else if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await (await caches.open(cacheName)).match("/offline.html");
        return offline ?? Response.error();
      }),
    );
  }
});
