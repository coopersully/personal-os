import { usePathname } from "expo-router";
import { type BottomTabBarProps, type BottomTabNavigationOptions, Tabs } from "expo-router/js-tabs";
import { type ReactElement, useEffect, useLayoutEffect } from "react";
import { Easing } from "react-native";
import { grantedScreens } from "../navigation/access";
import { useHeldPath } from "../navigation/held-path";
import { setOnScreen } from "../navigation/on-screen";
import { ShownPage } from "../navigation/shown";
import { useWorkspaceMotion } from "../navigation/workspace-motion";
import { ownerOf, workspaceOrder } from "../navigation/workspace-order";
import { motion, useTheme } from "../theme";
import { motionIsStill } from "./motion";
import { useFreshWorkspace, usePreloadedWorkspaces } from "./workspace-preload";

const granted = grantedScreens();

/** The new page fades in over the old one, which stays solid under it, so there is never a gap. */
function fade(focused: boolean): BottomTabNavigationOptions {
  return {
    transitionSpec: {
      animation: "timing",
      config: {
        duration: motionIsStill() ? 0 : motion.fade,
        easing: Easing.out(Easing.quad),
      },
    },
    sceneStyleInterpolator: ({ current }) => ({
      sceneStyle: {
        opacity: current.progress.interpolate({
          inputRange: [-1, 0, 1],
          outputRange: focused ? [0, 1, 0] : [1, 1, 1],
        }),
      },
    }),
  };
}

/**
 * The iPhone's workspaces. Each one stays where it was left, with its page and its scroll position,
 * and the others load quietly once the first has settled.
 */
export function WorkspaceStage() {
  const theme = useTheme();
  const active = ownerOf(useHeldPath()) ?? "index";
  const path = usePathname();
  useLayoutEffect(() => {
    setOnScreen(ownerOf(path));
    return () => setOnScreen(null);
  }, [path]);
  usePreloadedWorkspaces(active);
  useFreshWorkspace(active);
  return (
    <Tabs
      // "Back" from a page opened out of another workspace returns there.
      backBehavior="history"
      tabBar={(props) => <Opener {...props} />}
      screenLayout={({ route, children }: { route: { name: string }; children: ReactElement }) => (
        <ShownPage shown={route.name === active}>{granted({ route, children })}</ShownPage>
      )}
      screenOptions={({ route }) => ({
        headerShown: false,
        sceneStyle: { backgroundColor: theme.canvas },
        ...fade(route.name === active),
      })}
    >
      {/* The tabs draw only the pages declared here. With none, every workspace is blank. */}
      {workspaceOrder.map((name) => (
        <Tabs.Screen key={name} name={name} />
      ))}
    </Tabs>
  );
}

/** Lets the header open a workspace on the page it was left on. Draws nothing. */
function Opener({ state, descriptors, navigateToTab }: BottomTabBarProps) {
  const opener = useWorkspaceMotion()?.opener;
  useLayoutEffect(() => {
    if (!opener) return;
    opener.current = (id) => {
      const route = state.routes.find(({ name }) => name === id);
      if (!route || !descriptors[route.key]?.route.key) return false;
      navigateToTab(route.key);
      return true;
    };
  });
  useEffect(
    () => () => {
      if (opener) opener.current = () => false;
    },
    [opener],
  );
  return null;
}
