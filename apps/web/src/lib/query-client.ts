import { ApiClientError } from "@personal-os/api-client";
import { createCacheBoundSession } from "@personal-os/client-features/query";
import {
  type ClientSessionController,
  clientSessionScope,
} from "@personal-os/client-features/session";
import {
  type DefaultOptions,
  MutationCache,
  type Query,
  QueryCache,
  QueryClient,
} from "@tanstack/react-query";

// Native updater status belongs to the installation, not the signed-in server session.
const isSessionQuery = (query: Query) => query.meta?.sessionIndependent !== true;

const sessions = new WeakMap<QueryClient, ClientSessionController>();

/**
 * The shared session controller bound to an app QueryClient. Its current scope is the
 * account and server scoped reads may populate; an ended scope's reads are cancelled
 * and discarded. Undefined for clients not created by {@link createAppQueryClient}.
 */
export function appClientSession(client: QueryClient): ClientSessionController | undefined {
  return sessions.get(client);
}

export function createAppQueryClient(
  defaultOptions: DefaultOptions = {},
  options: { origin?: () => string | null } = {},
) {
  let sessionGeneration = 0;
  let sessionIdentity: unknown;
  const mutationSessions = new WeakMap<object, number>();
  const handleAccessDenial = (error: Error, deniedQuery?: Query<unknown, unknown>) => {
    if (!(error instanceof ApiClientError) || (error.status !== 401 && error.status !== 403))
      return;
    // A failed refresh may retain stale data for a network outage, but never
    // for an authoritative access denial. Cancel old-session requests too.
    const deniedQueries =
      error.status === 401
        ? client.getQueryCache().findAll({ predicate: isSessionQuery })
        : deniedQuery
          ? [deniedQuery]
          : [];
    if (error.status === 401) {
      session.reject();
      void client.cancelQueries({ predicate: isSessionQuery });
    }
    for (const query of deniedQueries) {
      query.setState({
        data: undefined,
        dataUpdatedAt: 0,
        error,
        errorUpdatedAt: Date.now(),
        fetchStatus: "idle",
        status: "error",
      });
    }
  };
  const client = new QueryClient({
    defaultOptions,
    queryCache: new QueryCache({ onError: handleAccessDenial }),
    mutationCache: new MutationCache({
      onMutate: (_variables, mutation) => {
        mutationSessions.set(mutation, sessionGeneration);
      },
      onError: (error, _variables, _context, mutation) => {
        if (mutationSessions.get(mutation) === sessionGeneration) handleAccessDenial(error);
      },
    }),
  });
  const session = createCacheBoundSession(client);
  sessions.set(client, session);
  client.getQueryCache().subscribe((event) => {
    if (event.query.queryKey.length !== 1 || event.query.queryKey[0] !== "me") return;
    const data = event.type === "removed" ? undefined : event.query.state.data;
    const identity = data && typeof data === "object" && "id" in data ? data.id : undefined;
    // Profile edits keep the session; logout, expiry, and a new identity replace it.
    if (identity !== sessionIdentity) {
      sessionIdentity = identity;
      sessionGeneration += 1;
      const scope = clientSessionScope({
        accountId: typeof identity === "string" ? identity : null,
        origin: options.origin?.() ?? null,
      });
      if (scope) session.confirm(scope);
      else session.signOut();
    }
  });
  return client;
}
