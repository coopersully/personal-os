// Register after load so the Expo worker can reuse the page's HTTP cache.
// Never replace an outstanding Vite retirement, even after a long wait. A
// timeout, failed update or redundant worker cannot tell us that edits are safe.
(() => {
  if ("__TAURI_INTERNALS__" in window || !("serviceWorker" in navigator)) return;
  const container = navigator.serviceWorker;
  const isVite = (worker) => worker && new URL(worker.scriptURL).pathname === "/sw.js";
  async function register() {
    let operation = "registration lookup";
    try {
      const current = await container.getRegistration("/");
      if (isVite(current?.installing) || isVite(current?.waiting)) return;
      if (isVite(current?.active)) {
        // Replace even a waiting /expo-sw.js from an earlier handoff. The retiring
        // worker unregisters after controlled tabs close. A later visit installs Expo.
        operation = "Vite retirement";
        if (current.active.state === "activated") await container.register("/sw.js");
        return;
      }
      operation = "Expo registration";
      await container.register("/expo-sw.js");
    } catch {
      // Browser exceptions can contain the page or worker URL.
      console.warn(`nohmi service worker ${operation} failed. Retrying on the next load.`);
    }
  }
  if (document.readyState === "complete") void register();
  else window.addEventListener("load", register, { once: true });
})();
