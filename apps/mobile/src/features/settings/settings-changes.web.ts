import {
  isWorkspaceSettingsChangedDetail,
  workspaceSettingsChangedEvent,
} from "@personal-os/client-features/query";
import type { QueryClient } from "@tanstack/react-query";

/**
 * In the browser, Settings is saved by the compatibility renderer, whose cache is not Expo's.
 * When it says a workspace's preferences changed, Expo re-reads its copy, so Calendar's view,
 * weekends and follow choices are current instead of waiting for the copy to go stale.
 */
export function followWorkspaceSettingsChanges(client: QueryClient, target: EventTarget = window) {
  const changed = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isWorkspaceSettingsChangedDetail(detail)) return;
    void client.invalidateQueries({
      queryKey: ["settings"],
      predicate: (query) => query.queryKey[3] === `workspace-${detail.workspace}`,
    });
  };
  target.addEventListener(workspaceSettingsChangedEvent, changed);
  return () => target.removeEventListener(workspaceSettingsChangedEvent, changed);
}
