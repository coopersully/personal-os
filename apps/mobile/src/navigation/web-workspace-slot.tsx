import { Navigator, Slot } from "expo-router";
import { createContext, useContext } from "react";

/** False while the web host covers the Expo pages. */
export const WebWorkspaceActive = createContext(true);

/**
 * Keeps nested navigators registered while the web host covers them; an inactive page never mounts.
 * Expo Router resets a navigator that unmounts to its first page, which rewrote the address to Today
 * the moment a web page such as Finances' Detailed view opened.
 */
export function WebWorkspaceSlot({ groups = [] }: { groups?: readonly string[] }) {
  const active = useContext(WebWorkspaceActive);
  const { state } = Navigator.useContext();
  const route = state.routes[state.index];
  return active || (route && groups.includes(route.name)) ? <Slot /> : null;
}

/** Keeps a nested navigator registered while the shell draws the frame around it. */
export function WebLeafLayout() {
  return (
    <Navigator>
      <WebWorkspaceSlot />
    </Navigator>
  );
}
