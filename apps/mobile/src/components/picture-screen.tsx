import { Stack, useFocusEffect } from "expo-router";
import { type PropsWithChildren, useCallback, useContext, useId, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { useTheme } from "../theme";
import { Picture, type PictureProps, pictureOverlap } from "./picture";
import { Screen } from "./screen";
import { useWorkspaceHeaderInset, WorkspaceHeroTone } from "./workspace-header-inset";

/** Pages with a drawing are on iPhone. The browser and the Mac keep their own layout. */
export const hasPictures = Platform.OS !== "web";

/**
 * A workspace page that opens on one large drawing made from the person's own data, with the rest
 * of the page on a rounded sheet below it. The workspace header and the status bar turn light
 * while a dark sky is behind them.
 */
export function PictureScreen({
  picture,
  children,
  refreshScope,
  onRefresh,
  tabBar = true,
}: PropsWithChildren<{
  picture: PictureProps;
  refreshScope?: readonly string[];
  onRefresh?: () => Promise<unknown>;
  tabBar?: boolean;
}>) {
  const t = useTheme();
  const inset = useWorkspaceHeaderInset();
  const report = useContext(WorkspaceHeroTone);
  const owner = useId();
  const height = useRef(Number.POSITIVE_INFINITY);
  const [visible, setVisible] = useState(true);
  const dark = picture.palette.dark;
  useFocusEffect(
    useCallback(() => {
      report.current(owner, visible ? (dark ? "dark" : "light") : null);
      return () => report.current(owner, null);
    }, [report, owner, visible, dark]),
  );
  return (
    <Screen
      chrome
      edgeToEdge
      tabBar={tabBar}
      refreshScope={refreshScope}
      onRefresh={onRefresh}
      onScroll={({ nativeEvent }) =>
        setVisible(nativeEvent.contentOffset.y < height.current - inset)
      }
    >
      <Stack.Screen options={{ statusBarStyle: (visible ? dark : t.dark) ? "light" : "dark" }} />
      <View
        onLayout={({ nativeEvent }) => {
          height.current = nativeEvent.layout.height;
        }}
      >
        <Picture {...picture} inset={inset} />
      </View>
      <View
        style={{
          flexGrow: 1,
          marginTop: -pictureOverlap,
          borderTopLeftRadius: pictureOverlap,
          borderTopRightRadius: pictureOverlap,
          backgroundColor: t.canvas,
          paddingHorizontal: 18,
          paddingTop: 20,
          gap: 16,
        }}
      >
        {children}
      </View>
    </Screen>
  );
}
