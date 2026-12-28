import { Stack, useFocusEffect } from "expo-router";
import { use, useCallback, useContext, useId, useRef, useState } from "react";
import { Platform } from "react-native";
import { useTheme } from "../theme";
import { HeaderRoom } from "./header-room";
import { pictureOverlap } from "./picture";
import type { PicturePalette } from "./picture-palette";
import { useWorkspaceHeaderInset, WorkspaceHeroTone } from "./workspace-header-inset";

/** Pages with a drawing are on iPhone. The browser and the Mac keep their own layout. */
export const hasPictures = Platform.OS !== "web";

/** Whether the drawing is still behind the header, for any page that scrolls one. */
export function usePictureScroll() {
  const workspaceInset = useWorkspaceHeaderInset();
  const room = use(HeaderRoom);
  // A page above the workspace has iPhone's own bar, which its drawing also passes under.
  const inset = workspaceInset || room;
  const height = useRef(Number.POSITIVE_INFINITY);
  const [visible, setVisible] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  return {
    inset,
    systemBar: workspaceInset === 0,
    visible,
    scrolled,
    onScroll: ({ nativeEvent }: { nativeEvent: { contentOffset: { y: number } } }) => {
      const { y } = nativeEvent.contentOffset;
      // The header blurs in the sky's color, so it lets go as the light sheet reaches it.
      setVisible(y < height.current - pictureOverlap - inset);
      setScrolled(y > 8);
    },
    /** Of the view around the drawing. */
    onLayout: ({ nativeEvent }: { nativeEvent: { layout: { height: number } } }) => {
      height.current = nativeEvent.layout.height;
    },
  };
}

/**
 * Turns the workspace header and the status bar to suit the sky behind them. `palette` is null
 * while the page shows no drawing.
 */
export function PictureTone({
  palette,
  scroll: { visible, scrolled },
}: {
  palette: PicturePalette | null;
  scroll: { visible: boolean; scrolled: boolean };
}) {
  const t = useTheme();
  const report = useContext(WorkspaceHeroTone);
  const owner = useId();
  const dark = visible && palette ? palette.dark : null;
  const backdrop = scrolled ? palette?.top : undefined;
  useFocusEffect(
    useCallback(() => {
      report.current(owner, dark === null ? null : dark ? "dark" : "light", backdrop);
      return () => report.current(owner, null);
    }, [report, owner, dark, backdrop]),
  );
  return (
    <Stack.Screen
      options={{
        statusBarStyle: (dark ?? t.dark) ? "light" : "dark",
        // The header draws its own blur, in the color of the page or of the sky.
        scrollEdgeEffects: { top: "hidden" },
      }}
    />
  );
}
