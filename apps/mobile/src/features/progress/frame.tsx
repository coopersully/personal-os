import type { Href } from "expo-router";
import { Stack } from "expo-router";
import { type PropsWithChildren, type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import Svg from "react-native-svg";
import { Action } from "../../components/forms/form-rows";
import { type PictureProps, Sky } from "../../components/picture";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { Screen } from "../../components/screen";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { PageTitle } from "../tasks/page-parts";
import { progressReads } from "./data";

/** The words and the drawing stand side by side from here. */
const sideBySide = 760;
const wideArtHeight = 260;

type ProgressPicture = Pick<PictureProps, "palette" | "title" | "artHeight" | "artLabel"> & {
  detail?: string | undefined;
  waiting?: boolean;
  art: (height: number, width?: number) => ReactNode;
};

/** The browser and Mac draw the same picture on a card at the top of the page. */
function Hero({ palette, title, detail, waiting, art, artLabel }: ProgressPicture) {
  const [width, setWidth] = useState(0);
  const wide = width >= sideBySide;
  const chart = Math.max(0, wide ? width - 360 : width);
  const drawing = chart > 0 && art(wideArtHeight, chart);
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ borderRadius: 24, overflow: "hidden", flexDirection: wide ? "row" : "column" }}
    >
      <Sky palette={palette} />
      <View
        style={{
          width: wide ? 360 : "100%",
          minHeight: 120,
          padding: 28,
          paddingBottom: wide || !drawing ? 28 : 0,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{
            color: palette.ink,
            fontSize: 30,
            lineHeight: 35,
            fontWeight: "700",
            letterSpacing: -0.7,
            opacity: waiting ? 0.6 : 1,
          }}
        >
          {title}
        </Text>
        {!!detail && (
          <Text style={{ color: palette.ink, fontSize: 17, lineHeight: 24, marginTop: 10 }}>
            {detail}
          </Text>
        )}
      </View>
      {!!drawing && (
        <View
          accessible={!!artLabel}
          accessibilityRole="image"
          accessibilityLabel={artLabel}
          style={{ width: chart, height: wideArtHeight }}
        >
          <Svg width={chart} height={wideArtHeight} viewBox={`0 0 ${chart} ${wideArtHeight}`}>
            {drawing}
          </Svg>
        </View>
      )}
    </View>
  );
}

/** A Progress page with a drawing: under a sky on the iPhone, below a card elsewhere. */
export function ProgressFrame({
  title,
  parent,
  picture,
  failed,
  children,
}: PropsWithChildren<{
  title: string;
  /** Where Back goes when this is the first page. */
  parent: Href;
  picture: ProgressPicture;
  /** Reads again. Only while the page has nothing to show. */
  failed?: (() => void) | undefined;
}>) {
  const body = failed ? <Action label="Try again" onPress={failed} /> : children;
  if (!hasPictures)
    return (
      <Screen refreshScope={progressReads}>
        <Stack.Screen options={{ title }} />
        <View style={{ gap: 20 }}>
          <Hero {...picture} />
          {body}
        </View>
      </Screen>
    );
  return (
    <WorkspaceChrome detail={{ title, onBack: () => leaveTo(parent) }}>
      <PictureScreen
        tabBar={false}
        refreshScope={progressReads}
        picture={{ ...picture, art: (height) => picture.art(height) }}
      >
        {body}
      </PictureScreen>
    </WorkspaceChrome>
  );
}

/** A page under Progress: words and rows on the page's own color. */
export function ProgressSubpage({
  title,
  parent,
  heading,
  detail,
  refreshScope = progressReads,
  children,
}: PropsWithChildren<{
  title: string;
  parent: Href;
  heading: string;
  detail?: string;
  refreshScope?: readonly string[];
}>) {
  const t = useTheme();
  const page = (
    <Screen chrome={hasPictures} refreshScope={refreshScope}>
      {!hasPictures && <Stack.Screen options={{ title }} />}
      <View style={{ gap: 14 }}>
        <PageTitle title={heading} />
        {!!detail && (
          <Text
            maxFontSizeMultiplier={1.6}
            style={{ color: t.secondary, fontSize: 16, lineHeight: 22 }}
          >
            {detail}
          </Text>
        )}
        {children}
      </View>
    </Screen>
  );
  return hasPictures ? (
    <WorkspaceChrome detail={{ title, onBack: () => leaveTo(parent) }}>{page}</WorkspaceChrome>
  ) : (
    page
  );
}
