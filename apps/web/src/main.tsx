import { registerSW } from "virtual:pwa-register";
import { probeSession } from "@personal-os/api-client/session";
import { heroReady, startLandingIntro } from "./features/public-site/landing-intro.js";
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

// A visitor the API confirms has no session gets the landing page alone at the site root. The
// signed-in application, most of the bundle, loads in every other case, including when the
// session check fails or times out.
async function start(container: HTMLElement) {
  if (
    isLandingRequest(window.location, isDesktopShell()) &&
    (await probeSession(import.meta.env.VITE_API_BASE_URL || window.location.origin)) === "absent"
  ) {
    const { mountLanding } = await import("./features/public-site/landing-entry.js");
    mountLanding(container);
    return;
  }
  const { mountApp } = await import("./app-entry.js");
  mountApp(container);
}

// The desktop shell never shows the landing page, so its prerendered markup must not sit on
// screen while the application chunk loads.
if (isDesktopShell()) root.replaceChildren();

const boot = start(root);
if (isLandingRequest(window.location, isDesktopShell())) {
  const reveal = startLandingIntro();
  void reveal?.(boot.then(() => heroReady(root))).catch(() => {});
}

boot.catch((error: unknown) => {
  // A chunk can fail to load after a deploy or on a poor connection. Say so and offer a reload.
  console.error("nohmi could not start.", error);
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.style.cssText = "margin:4rem auto;max-width:24rem;padding:0 1.5rem;text-align:center";
  message.append("nohmi could not load. ");
  const reload = document.createElement("button");
  reload.type = "button";
  reload.textContent = "Reload the page";
  reload.style.cssText = "font:inherit;text-decoration:underline;cursor:pointer";
  reload.addEventListener("click", () => window.location.reload());
  message.append(reload);
  root.replaceChildren(message);
});
