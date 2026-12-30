import type { NativePushConnection } from "@personal-os/domain";
import { type Href, router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";

/** The page that repairs this connection, with the repair already started when there is one. */
export function connectionRepair(problem: NativePushConnection): Href {
  const params = { id: problem.accountId, ...(problem.reconnect ? { reconnect: "1" } : {}) };
  return problem.provider === "plaid"
    ? { pathname: "/finance-account", params }
    : { pathname: "/settings/connections/account", params };
}

/** The page slides in before its repair opens over it; iOS drops a sheet shown during the slide. */
const settle = 600;

/**
 * Starts the page's own reconnect once when an alert sent the person here for it, as soon as `start`
 * is ready. Going back and opening the page again by hand starts nothing.
 */
export function useRepairFromAlert(start: (() => void) | undefined) {
  const { reconnect } = useLocalSearchParams<{ reconnect?: string }>();
  const latest = useRef(start);
  latest.current = start;
  const wanted = reconnect === "1" && !!start;
  useEffect(() => {
    if (!wanted) return;
    const timer = setTimeout(() => {
      router.setParams({ reconnect: "" });
      latest.current?.();
    }, settle);
    return () => clearTimeout(timer);
  }, [wanted]);
}
