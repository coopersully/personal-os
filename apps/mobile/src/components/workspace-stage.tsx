import { usePathname } from "expo-router";
import { type BottomTabBarProps, Tabs } from "expo-router/js-tabs";
import { type ReactElement, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing } from "react-native";
import { grantedScreens } from "../navigation/access";
import { useHeldPath } from "../navigation/held-path";
import { setOnScreen } from "../navigation/on-screen";
import { ShownPage } from "../navigation/shown";
import { useWorkspaceMotion } from "../navigation/workspace-motion";
import { ownerOf, workspaceOrder } from "../navigation/workspace-order";
import { motion, useTheme } from "../theme";
import { KeptRoom } from "./kept-room";
import { motionIsStill } from "./motion";
import { useFreshWorkspace, usePreloadedWorkspaces } from "./workspace-preload";

const granted = grantedScreens();

type Workspace = (typeof workspaceOrder)[number];
/**
 * iOS stacks the workspaces in menu order, whichever one is open. So each one above the open page is
 * clear and the rest are solid, and a switch only ever fades the upper of its two pages: in over the
 * page it leaves, or out to show the page it goes back to. Both are right from the first frame.
 */
const opacityUnder = (name: string, open: string) =>
  workspaceOrder.indexOf(name as Workspace) > workspaceOrder.indexOf(open as Workspace) ? 0 : 1;

/** The tabs keep the last page drawn for as long as their own animation runs, so it outlasts the fade. */
const lingering = 120;
/**
 * iOS takes a few frames to put a page back. Until then the page over it stays solid, or the bare
 * canvas would show through.
 */
const returning = 50;
const ease = Easing.out(Easing.quad);
const held = returning / (motion.fade + returning);
const easeOnceBack = (t: number) => (t <= held ? 0 : ease((t - held) / (1 - held)));
/** With Reduce Motion, the tabs take a page away on their own. It turns clear well after that. */
const cleared = 1_000;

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
  const [opacity] = useState(
    () =>
      new Map<string, Animated.Value>(
        workspaceOrder.map((name) => [name, new Animated.Value(opacityUnder(name, active))]),
      ),
  );
  return (
    <Tabs
      // "Back" from a page opened out of another workspace returns there.
      backBehavior="history"
      tabBar={(props) => <Opener {...props} opacity={opacity} />}
      screenLayout={({ route, children }: { route: { name: string }; children: ReactElement }) => (
        <ShownPage shown={route.name === active}>
          <KeptRoom>{granted({ route, children })}</KeptRoom>
        </ShownPage>
      )}
      screenOptions={({ route }) => ({
        headerShown: false,
        sceneStyle: { backgroundColor: theme.canvas },
        transitionSpec: {
          animation: "timing",
          config: { duration: motionIsStill() ? 0 : motion.fade + lingering },
        },
        sceneStyleInterpolator: () => ({ sceneStyle: { opacity: opacity.get(route.name) } }),
      })}
    >
      {/* The tabs draw only the pages declared here. With none, every workspace is blank. */}
      {workspaceOrder.map((name) => (
        <Tabs.Screen key={name} name={name} />
      ))}
    </Tabs>
  );
}

/**
 * Lets the header open a workspace on the page it was left on, and fades between them. It hears of a
 * switch in the same commit that draws it. Draws nothing.
 */
function Opener({
  state,
  descriptors,
  navigateToTab,
  opacity,
}: BottomTabBarProps & { opacity: ReadonlyMap<string, Animated.Value> }) {
  const open = state.routes[state.index]?.name;
  const last = useRef(open);
  useLayoutEffect(() => {
    const from = last.current;
    if (!open || !from || open === from) return;
    last.current = open;
    for (const [name, value] of opacity) {
      const toValue = opacityUnder(name, open);
      const changes = toValue !== opacityUnder(name, from);
      const seen = name === open || name === from;
      if (!changes && !seen) continue;
      const still = motionIsStill();
      const fades = changes && seen && !still;
      const away = fades && !toValue;
      Animated.timing(value, {
        toValue,
        // Only the upper page fades. The lower one turns solid at once, as a quick second switch can
        // find it still fading in, and a page between them changes unseen.
        duration: fades ? motion.fade + (away ? returning : 0) : 0,
        // Clearing it at once would show nothing until iOS has put the page under it back.
        delay: still && name === from && !toValue ? cleared : 0,
        easing: away ? easeOnceBack : ease,
        useNativeDriver: true,
      }).start();
    }
  }, [open, opacity]);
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
