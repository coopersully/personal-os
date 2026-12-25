import { Navigator, Slot } from "expo-router";
import { createContext, useContext } from "react";

export const WebWorkspaceActive = createContext(true);

/** Keep nested navigator registrations across renderer changes. An inactive leaf never mounts. */
export function WebWorkspaceSlot({ groups = [] }: { groups?: readonly string[] }) {
  const active = useContext(WebWorkspaceActive);
  const { state } = Navigator.useContext();
  const route = state.routes[state.index];
  return active || (route && groups.includes(route.name)) ? <Slot /> : null;
}

/** Root routes with a navigator of their own, which holds the page open inside them. */
const nestedRoutes: ReadonlySet<string> = new Set(["(workspaces)", "settings"]);

/**
 * The browser shell's root slot: it shows the open screen alone, and keeps the workspace and
 * Settings navigators under it registered without their pages. Expo Router resets a navigator that
 * unmounts to its first page, so closing an editor opened over a list would return to Today.
 */
export function WebRootSlot() {
  const { state, descriptors } = Navigator.useContext();
  const open = state.routes[state.index]?.key;
  return state.routes.map((route) =>
    route.key === open || nestedRoutes.has(route.name) ? (
      <WebWorkspaceActive.Provider key={route.key} value={route.key === open}>
        {descriptors[route.key]?.render()}
      </WebWorkspaceActive.Provider>
    ) : null,
  );
}

export function WebLeafLayout() {
  return (
    <Navigator>
      <WebWorkspaceSlot />
    </Navigator>
  );
}
