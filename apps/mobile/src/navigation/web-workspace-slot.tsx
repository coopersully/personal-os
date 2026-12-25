import { Navigator, Slot } from "expo-router";
import { createContext, type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { WebShellOwnsCapture } from "./web-shell-capture";

export const WebWorkspaceActive = createContext(true);

type HeaderControl = (item: object) => ReactNode;
type HeaderOptions = {
  headerShown?: boolean;
  headerLeft?: HeaderControl;
  headerRight?: HeaderControl;
};

/**
 * The header controls the open page declares. A browser has no native stack to draw them, and a
 * page offers its Close, Edit and Delete only there.
 */
function WebPageHeader({ options }: { options: HeaderOptions | undefined }) {
  const hosted = useContext(WebShellOwnsCapture);
  if (hosted || !options || options.headerShown === false) return null;
  const leading = options.headerLeft?.({});
  const trailing = options.headerRight?.({});
  if (!leading && !trailing) return null;
  return (
    <View style={styles.header}>
      {leading}
      <View style={styles.trailing}>{trailing}</View>
    </View>
  );
}

/** Keep nested navigator registrations across renderer changes. An inactive leaf never mounts. */
export function WebWorkspaceSlot({ groups = [] }: { groups?: readonly string[] }) {
  const active = useContext(WebWorkspaceActive);
  const { state, descriptors } = Navigator.useContext();
  const route = state.routes[state.index];
  return active || (route && groups.includes(route.name)) ? (
    <>
      {active && route ? <WebPageHeader options={descriptors[route.key]?.options} /> : null}
      <Slot />
    </>
  ) : null;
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
        {route.key === open ? <WebPageHeader options={descriptors[route.key]?.options} /> : null}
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

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12 },
  trailing: { marginLeft: "auto" },
});
