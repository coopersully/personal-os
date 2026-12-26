import { Stack } from "expo-router";
import type { PropsWithChildren } from "react";
import { Platform, View } from "react-native";
import { useTheme } from "../theme";
import { PageProblems } from "./feedback-places";
import { SystemHeaderBackdrop } from "./header-backdrop";
import { Picture, type PictureProps, pictureOverlap } from "./picture";
import { PictureTone, usePictureScroll } from "./picture-chrome";
import { Screen } from "./screen";

export { hasPictures, PictureTone, usePictureScroll } from "./picture-chrome";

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
  const scroll = usePictureScroll();
  return (
    <Screen
      chrome
      edgeToEdge
      underHeader
      tabBar={tabBar}
      refreshScope={refreshScope}
      onRefresh={onRefresh}
      onScroll={scroll.onScroll}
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
      <View onLayout={scroll.onLayout}>
        <Picture {...picture} inset={scroll.inset} />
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
        <PageProblems />
        {children}
      </View>
    </Screen>
  );
}
