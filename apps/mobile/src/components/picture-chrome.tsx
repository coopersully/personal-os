import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useContext, useId, useRef, useState } from "react";
import { Platform } from "react-native";
import { useTheme } from "../theme";
import { useWorkspaceHeaderInset, WorkspaceHeroTone } from "./workspace-header-inset";

/** Pages with a drawing are on iPhone. The browser and the Mac keep their own layout. */
export const hasPictures = Platform.OS !== "web";

/** Whether the drawing is still behind the header, for any page that scrolls one. */
export function usePictureScroll() {
  const inset = useWorkspaceHeaderInset();
  const height = useRef(Number.POSITIVE_INFINITY);
  const [visible, setVisible] = useState(true);
  return {
    inset,
    visible,
    onScroll: ({ nativeEvent }: { nativeEvent: { contentOffset: { y: number } } }) =>
      setVisible(nativeEvent.contentOffset.y < height.current - inset),
    /** Of the view around the drawing. */
    onLayout: ({ nativeEvent }: { nativeEvent: { layout: { height: number } } }) => {
      height.current = nativeEvent.layout.height;
    },
  };
}

/**
 * Turns the workspace header and the status bar to suit the sky behind them. `dark` is null while
 * the page shows no drawing.
 */
export function PictureTone({ dark, visible }: { dark: boolean | null; visible: boolean }) {
  const t = useTheme();
  const report = useContext(WorkspaceHeroTone);
  const owner = useId();
  const shown = visible && dark !== null;
  useFocusEffect(
    useCallback(() => {
      report.current(owner, shown ? (dark ? "dark" : "light") : null);
      return () => report.current(owner, null);
    }, [report, owner, shown, dark]),
  );
  return <Stack.Screen options={{ statusBarStyle: (shown ? dark : t.dark) ? "light" : "dark" }} />;
}
