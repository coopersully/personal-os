import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Platform, RefreshControl } from "react-native";
import { useTheme } from "../theme";
import { actionToast } from "./action-toast";
import { holdReadFeedback } from "./read-feedback-scope";
import { RefreshClient } from "./refresh-context";

export { RefreshClient } from "./refresh-context";
export { PageRefreshMark } from "./refresh-mark";

/**
 * Refresh server reads only; never reset local form state or replay a mutation. Pass the query
 * key roots the page reads, or its own refresh when the reads need more than a reread.
 */
export function usePageRefresh(scope?: readonly string[], custom?: () => Promise<unknown>) {
  const client = useContext(RefreshClient);
  const busy = useRef(false);
  const live = useRef(true);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const reread = async () => {
    const queries =
      client?.getQueryCache().findAll({
        type: "active",
        predicate: (query) => !!scope?.includes(String(query.queryKey[0])),
      }) ?? [];
    if (!queries.length) return;
    // The pull reports a failure once, however many of its reads fail.
    const release = holdReadFeedback(queries);
    try {
      const reads = await Promise.allSettled(
        queries.map((query) =>
          client?.refetchQueries(
            { type: "active", predicate: (candidate) => candidate === query },
            { throwOnError: true },
          ),
        ),
      );
      if (reads.some((read) => read.status === "rejected")) throw new Error("Refresh failed");
    } finally {
      release();
    }
  };
  const refresh = async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    try {
      await (custom ?? reread)();
    } catch {
      if (live.current) actionToast("Couldn’t refresh. Pull down to try again.").error();
    } finally {
      busy.current = false;
      if (live.current) setRefreshing(false);
    }
  };
  return { refreshing, refresh, enabled: !!custom || (!!client && !!scope?.length) };
}

/**
 * The native pull gesture. Its spinner is clear on iPhone, where `PageRefreshMark` stands in the
 * gap the pull opens, so render both.
 */
export function PageRefreshIndicator({
  refresh,
  offset = 0,
  children,
}: {
  refresh: ReturnType<typeof usePageRefresh>;
  offset?: number;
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
      tintColor={Platform.OS === "ios" ? "transparent" : t.ink}
    />
  );
}
