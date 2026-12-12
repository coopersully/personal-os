// Served at /register-pwa.js. Registers the Expo worker after `load`, so its install reads the
// shell the page has just loaded from the HTTP cache. Never inside the desktop webview.
//
// If the origin's registration still runs the Vite worker (`/sw.js`), another tab may be on the
// old app. Registering `/expo-sw.js` straight away would leave the Expo worker waiting behind it
// and point later update checks at `/expo-sw.js`, so that tab would never reach the retiring
// worker. Update to the retiring `/sw.js` first: it activates at once, unregisters and reloads
// every tab it controls, then the Expo worker registers fresh. If that update fails, the Vite
// registration is kept so the next load retries the handoff; this page works uncontrolled.
(() => {
  if ("__TAURI_INTERNALS__" in window || !("serviceWorker" in navigator)) return;
  const container = navigator.serviceWorker;
  const settled = (worker) =>
    new Promise((done) => {
      const finished = () => !worker || ["activated", "redundant"].includes(worker.state);
      if (finished()) return done();
      const timer = setTimeout(done, 10000);
      worker.addEventListener("statechange", () => {
        if (!finished()) return;
        clearTimeout(timer);
        done();
      });
    });
  async function retireVite() {
    const active = (await container.getRegistration("/"))?.active?.scriptURL;
    if (!active || new URL(active).pathname !== "/sw.js") return;
    const retiring = await container.register("/sw.js");
    await settled(retiring.installing ?? retiring.waiting ?? retiring.active);
  }
  const register = () =>
    retireVite()
      .then(() => container.register("/expo-sw.js"))
      .catch(() => {});
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
})();
