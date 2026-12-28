import { createFinanceOpenSync } from "@personal-os/api-client/finance-open-sync";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";
import { AppState } from "react-native";
import { useShown } from "../../navigation/shown";
import { useFinance } from "./data";

/**
 * While the Finances workspace is open, ask the API to sync stale connected accounts on entry and
 * whenever the app returns to the foreground. Background work: success and failure are silent,
 * like an autosave; there is no Sonner toast and no inline status.
 */
export function useFinanceOpenSync() {
  const { api, owner } = useFinance();
  // The workspace can be loaded before it is opened, and stays when another one is.
  const shown = useShown();
  const client = useQueryClient();
  // `session.api()` is a new client on every render; only the owner should restart this.
  const latestApi = useRef(api);
  latestApi.current = api;
  const latestShown = useRef(shown);
  const trigger = useRef(() => {});
  useLayoutEffect(() => {
    latestShown.current = shown;
  });
  useEffect(() => {
    if (!owner) return;
    const sync = createFinanceOpenSync({
      owner,
      refresh: () => {
        // Once left, the new figures are only marked as due. Opening Finances again reads them.
        void client.invalidateQueries({
          queryKey: ["finances", owner],
          ...(!latestShown.current && { refetchType: "none" }),
        });
      },
      request: () => latestApi.current.requestFinanceSync(),
    });
    trigger.current = () => {
      if (latestShown.current) sync.trigger();
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") trigger.current();
    });
    return () => {
      subscription.remove();
      trigger.current = () => {};
      sync.dispose();
    };
  }, [client, owner]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: every visit and every account asks.
  useEffect(() => {
    if (shown) trigger.current();
  }, [owner, shown]);
}
