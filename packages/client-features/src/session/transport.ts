import { createApiClient } from "@personal-os/api-client";
import { type ClientSessionScope, clientSessionScope } from "./scope.js";

/*
 * Transport injection for the typed API client (NOH-75).
 *
 * Shared features never choose how credentials travel. A renderer injects one of:
 * - `browser-cookie`: the browser's fetch with the HttpOnly session cookie
 *   (`credentials: "include"`); the renderer never sees the token.
 * - `secure-session`: iPhone fetch that attaches the Keychain-held human session as
 *   `Authorization: Session …`, omits cookies and refuses redirects.
 * - `desktop-bridge`: the Mac renderer's fetch that crosses Tauri IPC; the native host
 *   selects the server and attaches Keychain credentials outside the renderer.
 */

export const CLIENT_TRANSPORT_KINDS = [
  "browser-cookie",
  "secure-session",
  "desktop-bridge",
] as const;
export type ClientTransportKind = (typeof CLIENT_TRANSPORT_KINDS)[number];

export type ClientTransport = Readonly<{
  kind: ClientTransportKind;
  /** The API server origin this transport talks to; part of every cached read's scope. */
  origin: string;
  fetch: typeof globalThis.fetch;
}>;

/** A typed API client bound to an injected transport. */
export function createTransportApiClient(transport: ClientTransport) {
  return createApiClient({ baseUrl: new URL(transport.origin).origin, fetch: transport.fetch });
}

/**
 * Completes the authenticated identity read through `transport` and returns the scope
 * every account-bound cache entry must carry. Rejections (401) propagate unchanged so
 * the caller can report them to its session controller.
 */
export async function readAuthenticatedScope(
  transport: ClientTransport,
): Promise<ClientSessionScope> {
  const user = await createTransportApiClient(transport).getMe();
  const scope = clientSessionScope({ accountId: user.id, origin: transport.origin });
  if (!scope) throw new Error("The server returned an account without an identifier.");
  return scope;
}
