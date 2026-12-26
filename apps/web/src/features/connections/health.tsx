import type { ConnectedAccountHealth } from "@personal-os/domain";

export function connectionHealth(account: {
  health?: ConnectedAccountHealth;
  syncStatus?: string;
}): ConnectedAccountHealth {
  if (account.health) return account.health;
  if (account.syncStatus === "syncing") {
    return { message: null, nextSyncAt: null, recovery: null, state: "syncing" };
  }
  if (account.syncStatus === "error") {
    return {
      message: "This connection needs attention. nohmi is resolving this.",
      nextSyncAt: null,
      recovery: "operator",
      state: "service_attention",
    };
  }
  return { message: null, nextSyncAt: null, recovery: null, state: "ready" };
}

export function visibleConnectorRefreshInterval(): number | false {
  return typeof document === "undefined" || document.visibilityState === "visible" ? 30_000 : false;
}
