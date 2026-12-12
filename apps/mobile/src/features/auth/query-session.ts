import { createCacheBoundSession } from "@personal-os/client-features/query";
import {
  type ClientSessionController,
  clientSessionScope,
} from "@personal-os/client-features/session";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useAuth } from "./context";
import { mobileApiOrigin } from "./origin";
import type { SessionState } from "./session";

const sessions = new WeakMap<QueryClient, ClientSessionController>();

/**
 * Binds the shared session lifecycle to an Expo QueryClient: whenever the account or
 * server scope ends, its scoped reads are cancelled and discarded.
 */
export function bindQueryClientSession(client: QueryClient): ClientSessionController {
  const existing = sessions.get(client);
  if (existing) return existing;
  const session = createCacheBoundSession(client);
  sessions.set(client, session);
  return session;
}

export function queryClientSession(client: QueryClient): ClientSessionController | undefined {
  return sessions.get(client);
}

/**
 * Reports the native auth state. `checking` and `unavailable` keep the current scope:
 * a restore in progress or an outage is not proof the session ended.
 */
export function reportAuthState(
  session: ClientSessionController,
  state: Pick<SessionState, "status" | "user"> | undefined,
  origin: string,
) {
  if (state?.status === "signedIn") {
    const scope = clientSessionScope({ accountId: state.user?.id, origin });
    if (scope) session.confirm(scope);
  } else if (state?.status === "signedOut") session.signOut();
}

/** Keeps `client`'s shared session in step with sign-in, sign-out and unmount. */
export function useQueryClientSession(client: QueryClient, origin = mobileApiOrigin) {
  const { state } = useAuth() as { state?: SessionState };
  const session = bindQueryClientSession(client);
  useEffect(() => reportAuthState(session, state, origin), [session, state, origin]);
  // The provider is keyed by account; leaving it ends that account's scope.
  useEffect(() => () => void session.signOut(), [session]);
  return session;
}
