import { Navigator, Slot } from "expo-router";
import { createContext, type PropsWithChildren, type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { HeaderRoom } from "../components/header-room";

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
function WebPageHeader({
  options,
  closes = true,
  children,
}: PropsWithChildren<{
  options: HeaderOptions | undefined;
  /** Off where the page has its own way back, so it does not offer two. */
  closes?: boolean;
}>) {
  const above = useContext(HeaderRoom);
  const shown = options?.headerShown !== false;
  const leading = closes && shown && options?.headerLeft?.({});
  const trailing = shown && options?.headerRight?.({});
  const controls = !!leading || !!trailing;
  return (
    <>
      {controls && (
        <View style={styles.header}>
          {leading}
          <View style={styles.trailing}>{trailing}</View>
        </View>
      )}
      {/* The page scrolls behind the app bar unless its own controls stand between them. */}
      <HeaderRoom value={controls ? 0 : above}>{children}</HeaderRoom>
    </>
  );
}

/** Keep nested navigator registrations across renderer changes. An inactive leaf never mounts. */
export function WebWorkspaceSlot({
  groups = [],
  framed = [],
}: {
  groups?: readonly string[];
  /** Pages that draw their own way back. */
  framed?: readonly string[];
}) {
  const active = useContext(WebWorkspaceActive);
  const { state, descriptors } = Navigator.useContext();
  const route = state.routes[state.index];
  return active || (route && groups.includes(route.name)) ? (
    <WebPageHeader
      options={active && route ? descriptors[route.key]?.options : undefined}
      closes={!route || !framed.includes(route.name)}
    >
      <Slot />
    </WebPageHeader>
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
  // Nothing is open here while the web host draws the page.
  const shown = useContext(WebWorkspaceActive);
  const { state, descriptors } = Navigator.useContext();
  const open = shown ? state.routes[state.index]?.key : undefined;
  return state.routes.map((route) =>
    route.key === open || nestedRoutes.has(route.name) ? (
      <WebWorkspaceActive.Provider key={route.key} value={route.key === open}>
        <WebPageHeader options={route.key === open ? descriptors[route.key]?.options : undefined}>
          {descriptors[route.key]?.render()}
        </WebPageHeader>
      </WebWorkspaceActive.Provider>
    ) : null,
  );
}

/** Keeps a nested navigator registered while the shell draws the frame around it. */
export function WebLeafLayout({ framed }: { framed?: readonly string[] }) {
  return (
    <Navigator>
      <WebWorkspaceSlot {...(framed && { framed })} />
    </Navigator>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12 },
  trailing: { marginLeft: "auto" },
});
