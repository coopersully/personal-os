import { Stack } from "expo-router";
import { type PropsWithChildren, useState } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import { useTheme } from "../theme";
import { PageProblems } from "./feedback-places";
import { SystemHeaderBackdrop } from "./header-backdrop";
import {
  Picture,
  type PictureProps,
  pictureOverlap,
  pictureWidth,
  summaryArtHeight,
} from "./picture";
import { PictureTone, usePictureScroll } from "./picture-chrome";
import type { PictureSummary } from "./picture-summary";
import { Screen } from "./screen";
import { SummaryOverlay } from "./summary-overlay";

export { hasPictures, PictureTone, usePictureScroll } from "./picture-chrome";

/**
 * A workspace page that opens on one large drawing made from the person's own data, with the rest
 * of the page on a rounded sheet below it. The workspace header and the status bar turn light
 * while a dark sky is behind them.
 */
export function PictureScreen({
  picture,
  summary,
  children,
  refreshScope,
  onRefresh,
  tabBar = true,
}: PropsWithChildren<{
  picture: PictureProps;
  /** The page's summary, from `usePictureSummary`. It lies over the sheet until it is dismissed. */
  summary?: PictureSummary;
  refreshScope?: readonly string[];
  onRefresh?: () => Promise<unknown>;
  tabBar?: boolean;
}>) {
  const t = useTheme();
  const scroll = usePictureScroll();
  const { width, height } = useWindowDimensions();
  // The usual height of the sky until it is measured, so the summary doesn't jump into place.
  const [sky, setSky] = useState(
    () => scroll.inset + 64 + summaryArtHeight * Math.min(width / pictureWidth, 1.4),
  );
  const covered = !!summary?.open;
  const page = (
    <Screen
      chrome
      edgeToEdge
      underHeader
      tabBar={tabBar}
      refreshScope={refreshScope}
      onRefresh={onRefresh}
      held={covered}
      onScroll={(event) => {
        if (summary) summary.atTop.current = event.nativeEvent.contentOffset.y <= 8;
        scroll.onScroll(event);
      }}
    >
      <PictureTone palette={picture.palette} scroll={scroll} />
      {/* A page above the workspace has the system header. It blurs the drawing in
          the sky's color, then the page in its own. Android's stays solid. */}
      {scroll.systemBar && (
        <Stack.Screen
          options={{
            ...(Platform.OS === "ios"
              ? {
                  headerBackground: () =>
                    !scroll.visible ? (
                      <SystemHeaderBackdrop />
                    ) : scroll.scrolled ? (
                      <SystemHeaderBackdrop sky={picture.palette} />
                    ) : null,
                }
              : {
                  headerStyle: {
                    backgroundColor: scroll.visible ? picture.palette.top : t.canvas,
                  },
                }),
            headerTintColor: scroll.visible ? picture.palette.ink : t.ink,
            headerUserInterfaceStyle: (scroll.visible ? picture.palette.dark : t.dark)
              ? "dark"
              : "light",
          }}
        />
      )}
      <View
        onLayout={(event) => {
          scroll.onLayout(event);
          setSky(event.nativeEvent.layout.height);
        }}
      >
        <Picture {...picture} inset={scroll.inset} />
      </View>
      <View
        // Drawn for the blur, and silent to VoiceOver until the summary is gone.
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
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
        <PageProblems onChange={summary?.setBlocked} />
        {children}
      </View>
    </Screen>
  );
  if (!summary) return page;
  const { words, workspace, dismiss } = summary;
  return (
    <View style={{ flex: 1 }}>
      {page}
      {covered && words && (
        <SummaryOverlay
          workspace={workspace}
          // On a phone held sideways the drawing fills the window, so the words go over it.
          top={Math.min(sky - pictureOverlap, height / 2) - (scroll.systemBar ? scroll.inset : 0)}
          title={words.title}
          line={words.line}
          written={words.time ? { time: words.time } : undefined}
          action={words.action}
          dismiss={dismiss}
        />
      )}
    </View>
  );
}
