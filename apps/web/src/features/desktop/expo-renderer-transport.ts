import type { ClientTransport } from "@personal-os/client-features/session";
import { apiBaseUrl } from "../../api.js";
import { desktopFetch, isDesktop } from "./bridge.js";

/** Routes desktop API requests through native IPC, which selects the server and owns credentials. */
export function expoRendererTransport(): ClientTransport {
  const desktop = isDesktop();
  return {
    kind: desktop ? "desktop-bridge" : "browser-cookie",
    origin: apiBaseUrl(import.meta.env.VITE_API_BASE_URL, desktop),
    fetch: desktop ? desktopFetch : window.fetch.bind(window),
  };
}
