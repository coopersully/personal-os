export type WebHostModule = typeof import("@personal-os/web/expo-host");

let loaded: WebHostModule | null = null;
let loading: Promise<WebHostModule> | null = null;

/**
 * The only way the Expo app reaches the web host (the web shell and every web-only page). Every
 * caller loads it through this one dynamic import and never imports it statically, so the web
 * host stays a single lazy chunk instead of being hoisted into the bundle every route loads.
 * A failed load is forgotten, so the next caller retries it.
 */
export function loadWebHost(): Promise<WebHostModule> {
  loading ??= import("@personal-os/web/expo-host").then(
    (host) => {
      loaded = host;
      return host;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** The web host once it has loaded, so a caller can render it without suspending again. */
export function loadedWebHost(): WebHostModule | null {
  return loaded;
}
