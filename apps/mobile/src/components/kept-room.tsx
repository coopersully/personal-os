import { type PropsWithChildren, useContext, useRef } from "react";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { useShown } from "../navigation/shown";
import { WorkspaceClearance } from "./workspace-clearance";

/**
 * The room around a kept page, as it was when the person last saw it. The bar at the bottom belongs
 * to the page that is open, so without this a page out of sight would lose its room below, get
 * shorter, and come back scrolled higher when it was left at its end.
 */
export function KeptRoom({ children }: PropsWithChildren) {
  const now = { insets: useSafeAreaInsets(), clearance: useContext(WorkspaceClearance) };
  const kept = useRef(now);
  if (useShown()) kept.current = now;
  const { insets, clearance } = kept.current;
  return (
    <SafeAreaInsetsContext.Provider value={insets}>
      <WorkspaceClearance.Provider value={clearance}>{children}</WorkspaceClearance.Provider>
    </SafeAreaInsetsContext.Provider>
  );
}
