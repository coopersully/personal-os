// Served at /sw.js, the script URL the Vite PWA registered. A browser still running the Vite
// Workbox worker fetches this file on its next update check (every navigation and every Vite
// page load), installs it at once and hands the tabs over to the Expo export:
//   1. delete the Vite worker's Workbox caches, which hold the old shell and navigation fallback;
//   2. unregister, so the next navigation goes to the network and gets the Expo document;
//   3. reload the tabs this registration controls; the Expo document registers /expo-sw.js.
// It has no fetch handler: while it is active every request goes to the network and nothing is
// stored. It installs without any network work, so an interrupted install only delays the
// handoff to the next update check and leaves the old worker serving its complete shell.
// It never clears domain state. Web Storage (queued mail sends, edit recovery) is out of a
// worker's reach, and IndexedDB and other Cache Storage entries are deliberately left alone.
const retiredCache = /^workbox-/;
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // A cache that cannot be deleted must not keep the old registration alive.
      try {
        for (const name of await caches.keys()) {
          if (retiredCache.test(name)) await caches.delete(name);
        }
      } catch {}
      await self.registration.unregister();
      const windows = await self.clients.matchAll({ type: "window" });
      await Promise.all(windows.map((client) => client.navigate(client.url).catch(() => null)));
    })(),
  );
});
