import { type PropsWithChildren, useContext } from "react";
import { Platform, type ScrollViewProps, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme";
import { PageProblems } from "./feedback-places";
import { useHeaderRoom } from "./header-room";
import { KeyboardScrollView } from "./keyboard-scroll-view";
import { PageRefreshIndicator, PageRefreshMark, usePageRefresh } from "./page-refresh";
import { WorkspaceClearance } from "./workspace-clearance";
import { useWorkspaceHeaderInset } from "./workspace-header-inset";

export function Screen({
  children,
  chrome = false,
  scroll = true,
  edgeToEdge = false,
  contentMaxWidth,
  backgroundColor,
  bounces = true,
  fadingScrollbar = false,
  tabBar = false,
  held = false,
  onScroll,
  onRefresh,
  refreshScope,
}: PropsWithChildren<{
  chrome?: boolean;
  scroll?: boolean;
  /** The page reaches under the header. Without `scroll`, only its top does. */
  edgeToEdge?: boolean;
  contentMaxWidth?: number | undefined;
  backgroundColor?: string;
  bounces?: boolean;
  fadingScrollbar?: boolean;
  /** The page sits under the workspace dock, which floats over the bottom of the page. */
  tabBar?: boolean;
  /** A summary lies over the page, which waits at its top. */
  held?: boolean;
  onScroll?: ScrollViewProps["onScroll"];
  onRefresh?: () => Promise<unknown>;
  /**
   * Query key roots a pull rereads. A page that shows data sets this or `onRefresh`; an editor
   * holding a draft sets neither.
   */
  refreshScope?: readonly string[];
}>) {
  const theme = useTheme();
  const refresh = usePageRefresh(refreshScope, onRefresh);
  const content = contentMaxWidth
    ? [styles.content, { maxWidth: contentMaxWidth }]
    : styles.content;
  const insets = useSafeAreaInsets();
  const headerInset = useWorkspaceHeaderInset();
  const room = useHeaderRoom();
  // A page that opens on a drawing starts below a system bar in the drawing's own color.
  const under = scroll && !(edgeToEdge && Platform.OS === "ios");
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
        ...(under && room.up),
      }}
    >
      <View style={{ flex: 1, overflow: "hidden" }}>
        {scroll ? (
          <KeyboardScrollView
            style={room.clear}
            bounces={bounces}
            held={held}
            {...(Platform.OS === "web" && fadingScrollbar ? { dataSet: { fadingScroll: "" } } : {})}
            refreshControl={
              refresh.enabled ? (
                <PageRefreshIndicator refresh={refresh} offset={headerInset + room.top} />
              ) : undefined
            }
            onScroll={onScroll}
            scrollIndicatorInsets={{ top: headerInset + room.top }}
            contentInsetAdjustmentBehavior={headerInset > 0 ? "never" : "automatic"}
            contentContainerStyle={[
              edgeToEdge ? styles.edgeContent : content,
              {
                paddingTop: room.top + (edgeToEdge ? 0 : headerInset + (chrome ? 4 : 16)),
                paddingBottom: Math.max(bottom, 20),
              },
            ]}
          >
            {refresh.enabled && (
              <PageRefreshMark refreshing={refresh.refreshing} top={headerInset} />
            )}
            {!edgeToEdge && <PageProblems />}
            {children}
          </KeyboardScrollView>
        ) : (
          <View
            style={[
              content,
              {
                flex: 1,
                minHeight: 0,
                paddingTop: edgeToEdge ? 0 : headerInset,
                paddingBottom: bottom,
              },
            ]}
          >
            {!edgeToEdge && <PageProblems />}
            {children}
          </View>
        )}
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
