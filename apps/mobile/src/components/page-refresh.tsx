import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Platform, RefreshControl } from "react-native";
import { useTheme } from "../theme";
import { actionToast } from "./action-toast";

import { RefreshClient, RefreshScope } from "./refresh-context";

export { RefreshClient, RefreshScope } from "./refresh-context";
/** Refresh server reads only; never reset local form state or replay a mutation. */
export function usePageRefresh(scope?: readonly string[], custom?: () => Promise<unknown>) {
  const client = useContext(RefreshClient);
  const inherited = useContext(RefreshScope);
  const roots = scope ?? inherited;
  const busy = useRef(false);
  const live = useRef(true);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const refresh = async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    try {
      if (custom) {
        await custom();
        return;
      }
      const queries =
        client?.getQueryCache().findAll({
          type: "active",
          predicate: (query) => roots.includes(String(query.queryKey[0])),
        }) ?? [];
      if (!queries.length) return;
      await client?.refetchQueries(
        { type: "active", predicate: (query) => queries.includes(query) },
        { throwOnError: true },
      );
    } catch {
      if (live.current) actionToast("Couldn’t refresh. Pull down to try again.").error();
    } finally {
      busy.current = false;
      if (live.current) setRefreshing(false);
    }
  };
  return { refreshing, refresh, enabled: !!client || !!custom };
}
export function PageRefreshControl({
  scope,
  onRefresh,
  offset = 0,
  children,
}: {
  scope?: readonly string[];
  onRefresh?: () => Promise<unknown>;
  offset?: number;
  children?: ReactNode;
}) {
  const refresh = usePageRefresh(scope, onRefresh);
  return (
    <PageRefreshIndicator refresh={refresh} offset={offset}>
      {children}
    </PageRefreshIndicator>
  );
}
export function PageRefreshIndicator({
  refresh,
  offset,
  children,
}: {
  refresh: ReturnType<typeof usePageRefresh>;
  offset: number;
  children?: ReactNode;
}) {
  const t = useTheme();
  // React Native Web inserts the whole scroll view as the refresh control’s child.
  if (Platform.OS === "web" && children !== undefined) return <>{children}</>;
  return (
    <RefreshControl
      enabled={refresh.enabled}
      refreshing={refresh.refreshing}
      onRefresh={() => void refresh.refresh()}
      progressViewOffset={offset}
      tintColor={t.ink}
    />
  );
}
