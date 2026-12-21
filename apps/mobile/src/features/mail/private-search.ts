import { MAIL_MESSAGE_RESOURCE, resourceQueryMeta } from "@personal-os/client-features/query";
import { isMailSearchReference } from "@personal-os/domain";
import { QueryClient, QueryClientContext, QueryObserver, skipToken } from "@tanstack/react-query";
import { useContext, useEffect, useState } from "react";
import { privateSearchId } from "./private-search-id";

const key = (owner: string, epoch: number, scope: string) =>
  ["mail", owner, "private-search", epoch, scope] as const;
type Entries = ReadonlyMap<string, { text: string; accountIds?: string[] }>;
const policy = { meta: resourceQueryMeta(MAIL_MESSAGE_RESOURCE), gcTime: 30 * 60_000 };

/** Native inbox selection is local state, so a switch also revokes old route references. */
export function clearInboxSearch(client: QueryClient | undefined, owner?: string, epoch = 0) {
  if (client && owner)
    client.setQueryData<Entries>(key(owner, epoch, "native"), (prev) =>
      prev?.size ? new Map() : prev,
    );
}

/** Legacy search links remain readable. An expired reference is never a new keyword search. */
export function readMailSearch(
  client: QueryClient,
  owner: string | undefined,
  epoch: number,
  route: string,
  scope = "native",
) {
  if (!isMailSearchReference(route.trim())) return route;
  return owner
    ? client.getQueryData<Entries>(key(owner, epoch, scope))?.get(route)?.text
    : undefined;
}

/**
 * The signed-in query client owns a small in-memory history for Back and reopening a thread.
 * Only an opaque reference enters navigation. A session change, cache clear or reload revokes it.
 */
export function usePrivateMailSearch(owner: string | undefined, epoch = 0, scope = "native") {
  const shared = useContext(QueryClientContext);
  // Standalone chrome without a provider keeps its own lifetime, never a process-wide cache.
  const [local] = useState(() => shared ?? new QueryClient());
  const client = shared ?? local;
  // Manual writes alone never reset TanStack's first GC deadline. Keep the memory-only
  // entry observed while the reader is mounted, then collect it after inactivity.
  useEffect(() => {
    if (!owner) return;
    const observer = new QueryObserver<Entries>(client, {
      ...policy,
      queryKey: key(owner, epoch, scope),
      queryFn: skipToken,
      enabled: false,
    });
    return observer.subscribe(() => {});
  }, [client, owner, epoch, scope]);
  return {
    read: (route: string) => readMailSearch(client, owner, epoch, route, scope),
    accounts: (route: string) =>
      owner
        ? client.getQueryData<Entries>(key(owner, epoch, scope))?.get(route)?.accountIds
        : undefined,
    save: (text: string, accountIds?: string[]) => {
      if (!owner || (!text && !accountIds?.length)) return "";
      const token = `~mail-search-${privateSearchId()}`;
      const queryKey = key(owner, epoch, scope);
      const entries = new Map(client.getQueryData<Entries>(queryKey));
      entries.set(token, { text, ...(accountIds?.length ? { accountIds: [...accountIds] } : {}) });
      if (entries.size > 128) {
        const oldest = entries.keys().next().value;
        if (oldest) entries.delete(oldest);
      }
      client
        .getQueryCache()
        .build<Entries>(client, {
          queryKey,
          ...policy,
        })
        .setData(entries);
      return token;
    },
  };
}
