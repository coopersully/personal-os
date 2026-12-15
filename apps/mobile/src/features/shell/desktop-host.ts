import { listen } from "@tauri-apps/api/event";

/**
 * The Mac app's request path for the Expo renderer (NOH-300). Inside Tauri the renderer holds no
 * credential and never fetches the API directly: every request crosses IPC to the native host,
 * which selects the server, attaches the Keychain session and refuses redirects. This mirrors
 * `desktopFetch` in the Vite renderer and uses the same `desktop_settings` and `desktop_request`
 * commands, through Tauri's own invoke so the Expo bundle needs no extra dependency.
 */
type TauriInternals = { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };

function internals(): TauriInternals | undefined {
  if (typeof window === "undefined") return undefined;
  const host = (window as Window & { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return typeof host?.invoke === "function" ? host : undefined;
}

export const isDesktopHost = () => internals() !== undefined;

let selectedServer: Promise<string> | undefined;

function serverUrl(host: TauriInternals) {
  selectedServer ??= host
    .invoke<{ settings: { serverUrl: string } }>("desktop_settings")
    .then(({ settings }) => settings.serverUrl)
    .catch((error: unknown) => {
      selectedServer = undefined;
      throw error;
    });
  return selectedServer;
}

/** Forgets the selected server, so the next request asks the host again (after a server change). */
export function resetDesktopServer() {
  selectedServer = undefined;
}

/** The server origin the host has selected, for account-scoped cache keys. */
export async function desktopServerOrigin() {
  const host = internals();
  if (!host) throw new Error("The Mac app is not available.");
  return new URL(await serverUrl(host)).origin;
}

const cancelled = () => new DOMException("Request cancelled", "AbortError");

export const desktopHostFetch: typeof fetch = async (input, init) => {
  const host = internals();
  if (!host) throw new Error("The Mac app is not available.");
  const server = await serverUrl(host);
  const request = new Request(input, init);
  if (request.signal.aborted) throw cancelled();
  const url = new URL(request.url);
  const body = request.body === null ? null : await request.text();
  const response = await host.invoke<{ status: number; body: string }>("desktop_request", {
    request: {
      serverUrl: server,
      path: `${url.pathname}${url.search}`,
      method: request.method,
      body,
    },
  });
  // A response that arrives after cancellation is dropped, as the Vite renderer drops it.
  if (request.signal.aborted) throw cancelled();
  return new Response(response.status === 204 ? null : response.body, {
    status: response.status,
    headers: { "content-type": "application/json" },
  });
};

/**
 * Follows the native host's session events, as the Vite renderer does: a server change
 * (`desktop-settings-changed` with `serverChanged`) forgets the selected server before the
 * caller re-reads the account, and `desktop-session-invalidated` asks the caller to re-read it,
 * which signs out a rejected session. Returns the cleanup.
 */
export function followDesktopSession(handlers: {
  reread: () => void;
  failed: () => void;
}): () => void {
  if (!isDesktopHost()) return () => undefined;
  let disposed = false;
  const stops: Array<() => void> = [];
  void Promise.allSettled([
    listen<{ serverChanged?: boolean }>("desktop-settings-changed", ({ payload }) => {
      if (disposed || !payload?.serverChanged) return;
      resetDesktopServer();
      handlers.reread();
    }),
    listen("desktop-session-invalidated", () => {
      if (!disposed) handlers.reread();
    }),
  ]).then((results) => {
    for (const result of results) if (result.status === "fulfilled") stops.push(result.value);
    if (disposed) for (const stop of stops.splice(0)) stop();
    else if (results.some((result) => result.status === "rejected")) handlers.failed();
  });
  return () => {
    disposed = true;
    for (const stop of stops.splice(0)) stop();
  };
}
