import { MAIL_MESSAGE_RESOURCE, resourceQueryMeta } from "@personal-os/client-features/query";
import { QueryClient, QueryClientContext } from "@tanstack/react-query";
import { useContext, useState } from "react";
import { privateSearchId } from "./private-search-id";

const reference = /^~mail-search-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu;
const key = (owner: string, epoch: number) => ["mail", owner, "private-search", epoch] as const;
type Entries = ReadonlyMap<string, string>;

/** Legacy search links remain readable. An expired reference is never a new keyword search. */
export function readMailSearch(
  client: QueryClient,
  owner: string | undefined,
  epoch: number,
  route: string,
) {
  if (!reference.test(route)) return route;
  return owner ? client.getQueryData<Entries>(key(owner, epoch))?.get(route) : undefined;
}

/**
 * The signed-in query client owns a small in-memory history for Back and reopening a thread.
 * Only an opaque reference enters navigation. A session change, cache clear or reload revokes it.
 */
export function usePrivateMailSearch(owner: string | undefined, epoch = 0) {
  const shared = useContext(QueryClientContext);
  // Standalone chrome without a provider keeps its own lifetime, never a process-wide cache.
  const [local] = useState(() => shared ?? new QueryClient());
  const client = shared ?? local;
  return {
    read: (route: string) => readMailSearch(client, owner, epoch, route),
    save: (text: string) => {
      if (!owner || !text) return "";
      const token = `~mail-search-${privateSearchId()}`;
      const queryKey = key(owner, epoch);
      const entries = new Map(client.getQueryData<Entries>(queryKey));
      entries.set(token, text);
      if (entries.size > 128) {
        const oldest = entries.keys().next().value;
        if (oldest) entries.delete(oldest);
      }
      client
        .getQueryCache()
        .build<Entries>(client, {
          queryKey,
          meta: resourceQueryMeta(MAIL_MESSAGE_RESOURCE),
          gcTime: 30 * 60_000,
        })
        .setData(entries);
      return token;
    },
  };
}
