import { registerSW } from "virtual:pwa-register";
import { hasSession } from "@personal-os/api-client/session";
import { isLandingRequest } from "./public-entry.js";
import { isDesktopShell, prepareWebDocument } from "./web-document.js";

prepareWebDocument();

if (import.meta.env.PROD && !isDesktopShell()) {
  registerSW({ immediate: true });
} else {
  void clearDevelopmentPwaState();
}

async function clearDevelopmentPwaState() {
  if ("serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  }

  if ("caches" in window) {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));
  }
}

const root = document.getElementById("root");
if (!root) throw new Error("The application root is missing.");

// A visitor without a session at the site root gets the landing page alone. The signed-in
// application, most of the bundle, loads only when it is needed.
async function start(container: HTMLElement) {
  if (
    isLandingRequest(window.location, isDesktopShell()) &&
    !(await hasSession(import.meta.env.VITE_API_BASE_URL || window.location.origin))
  ) {
    const { mountLanding } = await import("./features/public-site/landing-entry.js");
    mountLanding(container);
    return;
  }
  const { mountApp } = await import("./app-entry.js");
  mountApp(container);
}

void start(root);
