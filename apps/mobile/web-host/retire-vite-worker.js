// Served at the Vite PWA's /sw.js, and at both worker addresses on hosts the app has left
// (deploy/nginx.conf), where it retires the Expo worker too. Let the browser wait for the last controlled
// client to leave. Vite's autoUpdate listener reloads on activation, even if the
// worker itself never navigates a tab. An editor may still have an unsaved change.
// No install work or fetch handler: after activation the next visit uses the network.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        for (const name of await caches.keys()) {
          if (/^(?:workbox-|nohmi-expo-shell-)/.test(name)) await caches.delete(name);
        }
      } catch {
        console.warn("nohmi cache cleanup failed. Continuing retirement.");
      }
      try {
        await self.registration.unregister();
      } catch {
        throw new Error("nohmi service worker unregistration failed.");
      }
    })(),
  );
});
