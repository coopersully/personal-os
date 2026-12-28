import { useId } from "react";
import { useWindowDimensions, View } from "react-native";
import Svg, { Defs, G, LinearGradient, Rect, Stop, Text } from "react-native-svg";
import { pictureOverlap, pictureWidth } from "../../components/picture";
import { useTheme } from "../../theme";
import type { TourPage } from "./tour-pages";

const screenHeight = 560;
const artTop = 128;

/** A small phone showing one page. It is one image: every word in it is part of the drawing. */
export function TourPicturePhone({ page }: { page: TourPage }) {
  const t = useTheme();
  const id = useId().replace(/:/g, "");
  const { height, width } = useWindowDimensions();
  // Smaller on a short phone, so the example stays in view with the words above it.
  const phone = Math.min(width - 96, Math.max(190, Math.min(262, (height - 420) * 0.62)));
  const { palette, screen } = page;
  const sky = artTop + page.artHeight;
  const sheet = sky - pictureOverlap;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Example. ${page.description}`}
      style={{
        alignSelf: "center",
        padding: 6,
        borderRadius: phone * 0.15,
        borderCurve: "continuous",
        backgroundColor: t.dark ? "#4a4a52" : "#202024",
      }}
    >
      <View style={{ borderRadius: phone * 0.128, borderCurve: "continuous", overflow: "hidden" }}>
        <Svg
          width={phone}
          height={(phone * screenHeight) / pictureWidth}
          viewBox={`0 0 ${pictureWidth} ${screenHeight}`}
        >
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset={0} stopColor={palette.top} />
              <Stop offset={0.55} stopColor={palette.middle} />
              <Stop offset={1} stopColor={palette.bottom} />
            </LinearGradient>
          </Defs>
          <Rect width={pictureWidth} height={screenHeight} fill={t.canvas} />
          <Rect width={pictureWidth} height={sky} fill={`url(#${id})`} />
          <Text x={22} y={78} fontSize={33} fontWeight="700" letterSpacing={-1} fill={palette.ink}>
            {screen.title}
          </Text>
          <Text x={22} y={106} fontSize={18} fill={palette.ink} opacity={0.85}>
            {screen.detail}
          </Text>
          <G transform={`translate(0 ${artTop})`}>{page.art()}</G>
          <Rect
            y={sheet}
            width={pictureWidth}
            height={screenHeight - sheet + pictureOverlap}
            rx={pictureOverlap}
            fill={t.canvas}
          />
          {screen.rows.map(([title, detail], index) => (
            <G key={title} transform={`translate(18 ${sheet + 22 + index * 84})`}>
              <Rect width={pictureWidth - 36} height={74} rx={20} fill={t.surface} />
              <Text x={20} y={33} fontSize={19} fontWeight="600" fill={t.ink}>
                {title}
              </Text>
              <Text x={20} y={56} fontSize={16} fill={t.secondary}>
                {detail}
              </Text>
            </G>
          ))}
        </Svg>
      </View>
    </View>
  );
}
