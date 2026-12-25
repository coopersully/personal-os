// Runs before the app's scripts. If one of them fails to download, the page would stay blank:
// reload once, then say so. Nothing has started yet, so no edits can be lost.
(() => {
  const key = "nohmi-load-retry";
  let failed = false;

  function showFailure() {
    const notice = document.createElement("main");
    notice.setAttribute("role", "alert");
    notice.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;justify-items:start;gap:.75rem;padding:1.5rem;background:Canvas;color:CanvasText;color-scheme:light dark;font:100% system-ui";
    const title = document.createElement("h1");
    title.textContent = "nohmi didn’t finish loading";
    title.style.cssText = "margin:0;font-size:1.6rem";
    const text = document.createElement("p");
    text.textContent = "Check your connection, then try again.";
    text.style.margin = "0";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Reload";
    button.style.cssText =
      "min-height:44px;padding:0 1.25rem;border:0;border-radius:999px;background:CanvasText;color:Canvas;font:inherit;font-weight:600;cursor:pointer";
    button.addEventListener("click", () => location.reload());
    notice.append(title, text, button);
    document.body.append(notice);
  }

  // Resource errors do not bubble, so listen in the capture phase.
  window.addEventListener(
    "error",
    (event) => {
      const source = event.target?.tagName === "SCRIPT" ? event.target.getAttribute("src") : null;
      // Route chunks load later and have their own error screen. Only the document's scripts count.
      if (failed || document.readyState === "complete" || !source?.startsWith("/_expo/static/"))
        return;
      failed = true;
      try {
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, "1");
          location.reload();
          return;
        }
      } catch {
        // Without storage a reload could repeat forever, so ask instead.
      }
      showFailure();
    },
    true,
  );
  window.addEventListener("load", () => {
    if (failed) return;
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Nothing was stored.
    }
  });
})();
