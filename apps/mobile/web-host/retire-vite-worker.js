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
        // A storage failure must not strand this registration.
      }
      await self.registration.unregister();
    })(),
  );
});
