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

export function WebLeafLayout() {
  return (
    <Navigator>
      <WebWorkspaceSlot />
    </Navigator>
  );
}
