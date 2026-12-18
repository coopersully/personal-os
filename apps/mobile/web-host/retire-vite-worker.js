// Served at the Vite PWA's /sw.js. Let the browser wait for the last controlled
// client to leave. Vite's autoUpdate listener reloads on activation, even if the
// worker itself never navigates a tab. An editor may still have an unsaved change.
// No install work or fetch handler: after activation the next visit uses the network.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        for (const name of await caches.keys()) {
          if (name.startsWith("workbox-")) await caches.delete(name);
        }
      } catch {
        console.warn("nohmi Workbox cache cleanup failed. Continuing retirement.");
      }
      try {
        await self.registration.unregister();
      } catch {
        throw new Error("nohmi service worker unregistration failed.");
      }
    })(),
  );
});
