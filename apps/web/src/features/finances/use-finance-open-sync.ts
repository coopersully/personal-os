import { createFinanceOpenSync } from "@personal-os/api-client/finance-open-sync";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../../api.js";
import { usePreferenceSession } from "../workspace-settings/account-save-session";

/** Every web Finance read uses a `finance…` root key; the shared `me` and Today reads do not. */
export function isFinanceQueryKey(queryKey: readonly unknown[]) {
  const root = queryKey[0];
  return typeof root === "string" && root.startsWith("finance");
}

/**
 * While Finances is open, ask the API to sync stale connected accounts on entry and whenever the
 * tab becomes visible again. Background work: success and failure are silent (no Sonner toast).
 */
export function useFinanceOpenSync() {
  const cache = useQueryClient();
  const { owner } = usePreferenceSession(cache);
  useEffect(() => {
    if (!owner) return;
    const sync = createFinanceOpenSync({
      owner,
      refresh: () => {
        void cache.invalidateQueries({ predicate: (query) => isFinanceQueryKey(query.queryKey) });
      },
      request: () => api.requestFinanceSync(),
    });
    sync.trigger();
    const visible = () => {
      if (document.visibilityState === "visible") sync.trigger();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      sync.dispose();
    };
  }, [cache, owner]);
}
