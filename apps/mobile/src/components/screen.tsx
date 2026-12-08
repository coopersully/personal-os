import type { PropsWithChildren } from "react";
import {
  Animated,
  Platform,
  ScrollView,
  type ScrollViewProps,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { regionMotion, useWorkspaceMotion } from "../navigation/workspace-motion";
import { useTheme } from "../theme";
import { RevealSections } from "./load-in";
import { PageRefreshControl } from "./page-refresh";
import { useWorkspaceHeaderInset } from "./workspace-header-inset";

export function Screen({
  children,
  chrome = false,
  scroll = true,
  edgeToEdge = false,
  backgroundColor,
  bounces = true,
  fadingScrollbar = false,
  tabBar = false,
  onScroll,
  onRefresh,
}: PropsWithChildren<{
  chrome?: boolean;
  scroll?: boolean;
  edgeToEdge?: boolean;
  backgroundColor?: string;
  bounces?: boolean;
  fadingScrollbar?: boolean;
  /** The page sits inside native tabs, whose floating bar covers the bottom of the page. */
  tabBar?: boolean;
  onScroll?: ScrollViewProps["onScroll"];
  onRefresh?: () => Promise<unknown>;
}>) {
  const theme = useTheme();
  const motion = useWorkspaceMotion();
  const insets = useSafeAreaInsets();
  const headerInset = useWorkspaceHeaderInset();
  // Native tabs add no insets of their own, so a tab page clears the floating bar itself.
  const tabBarInset = tabBar && Platform.OS === "ios" ? tabBarClearance : undefined;
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: backgroundColor ?? theme.canvas,
        paddingTop: 0,
      }}
    >
      <View style={{ flex: 1, overflow: "hidden" }}>
        <Animated.View
          style={[{ flex: 1 }, chrome && motion && regionMotion(motion.workspaceProgress, 20)]}
        >
          <Animated.View
            style={[
              { flex: 1 },
              chrome &&
                Platform.OS !== "ios" &&
                motion &&
                regionMotion(motion.pageProgress, 24, "x"),
            ]}
          >
            {scroll ? (
              <ScrollView
                bounces={bounces}
                {...(Platform.OS === "web" && fadingScrollbar
                  ? { dataSet: { fadingScroll: "" } }
                  : {})}
                refreshControl={
                  onRefresh ? (
                    <PageRefreshControl onRefresh={onRefresh} offset={headerInset} />
                  ) : undefined
                }
                onScroll={onScroll}
                scrollEventThrottle={16}
                scrollIndicatorInsets={{ top: headerInset }}
                automaticallyAdjustKeyboardInsets
                keyboardDismissMode="interactive"
                contentInsetAdjustmentBehavior={headerInset > 0 ? "never" : "automatic"}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={[
                  edgeToEdge ? styles.edgeContent : styles.content,
                  {
                    paddingTop: edgeToEdge ? 0 : headerInset + (chrome ? 4 : 16),
                    paddingBottom: tabBarInset ?? Math.max(insets.bottom, 20),
                  },
                ]}
              >
                {edgeToEdge ? children : <RevealSections>{children}</RevealSections>}
              </ScrollView>
            ) : (
              <View
                style={[
                  styles.content,
                  {
                    flex: 1,
                    minHeight: 0,
                    paddingTop: headerInset,
                    paddingBottom: tabBarInset ?? insets.bottom,
                  },
                ]}
              >
                {children}
              </View>
            )}
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}
/** Bottom space that keeps a page's last row above the floating native tab bar; lists use the same. */
export const tabBarClearance = 100;
const styles = StyleSheet.create({
  edgeContent: { width: "100%", alignSelf: "stretch", flexGrow: 1 },
  content: { width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 20 },
});
