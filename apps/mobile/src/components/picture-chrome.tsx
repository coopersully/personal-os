import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useContext, useId, useRef, useState } from "react";
import { Platform } from "react-native";
import { useTheme } from "../theme";
import { useHeaderRoom } from "./header-room";
import { pictureOverlap } from "./picture";
import type { PicturePalette } from "./picture-palette";
import {
  useWorkspaceHeaderInset,
  WorkspaceHeroTone,
  workspaceHeaderHeight,
} from "./workspace-header-inset";

/** Pages with a drawing are on iPhone. The browser and the Mac keep their own layout. */
export const hasPictures = Platform.OS !== "web";

/** Whether the drawing is still behind the header, for any page that scrolls one. */
export function usePictureScroll() {
  const inset = useWorkspaceHeaderInset();
  // Above the workspace the page passes under the system bar, which the drawing leaves first.
  const under = -useHeaderRoom().up.marginTop;
  const height = useRef(Number.POSITIVE_INFINITY);
  const [visible, setVisible] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  // The clock is the last thing the sky is behind.
  const clock = Math.max(0, inset - workspaceHeaderHeight) / 2;
  return {
    inset,
    visible,
    scrolled,
    onScroll: ({ nativeEvent }: { nativeEvent: { contentOffset: { y: number } } }) => {
      const { y } = nativeEvent.contentOffset;
      setVisible(y < height.current - pictureOverlap - clock - under);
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
