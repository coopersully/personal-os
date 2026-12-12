import { type PropsWithChildren, useContext } from "react";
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
import { PageRefreshControl } from "./page-refresh";
import { WorkspaceClearance } from "./workspace-clearance";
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
  /** The page sits under the workspace dock, which floats over the bottom of the page. */
  tabBar?: boolean;
  onScroll?: ScrollViewProps["onScroll"];
  onRefresh?: () => Promise<unknown>;
}>) {
  const theme = useTheme();
  const motion = useWorkspaceMotion();
  const insets = useSafeAreaInsets();
  const headerInset = useWorkspaceHeaderInset();
  const clearance = useContext(WorkspaceClearance);
  const bottom = Math.max(
    insets.bottom,
    chrome || tabBar ? clearance : 0,
    tabBar && Platform.OS === "ios" ? tabBarClearance : 0,
  );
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
                    paddingBottom: Math.max(bottom, 20),
                  },
                ]}
              >
                {children}
              </ScrollView>
            ) : (
              <View
                style={[
                  styles.content,
                  {
                    flex: 1,
                    minHeight: 0,
                    paddingTop: headerInset,
                    paddingBottom: bottom,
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
/** Bottom space that keeps a page's last row clear of the dock and its fade. */
export const tabBarClearance = 100;
const styles = StyleSheet.create({
  edgeContent: { width: "100%", alignSelf: "stretch", flexGrow: 1 },
  content: { width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 20 },
});
