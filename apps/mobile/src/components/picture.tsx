import { type ReactNode, useId } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { tabular } from "../theme";
import type { PicturePalette } from "./picture-palette";

/** Drawings are designed on a 390-point-wide canvas and scale with the phone. */
export const pictureWidth = 390;
/** How far the rounded page below covers the drawing. Keep labels above this band. */
export const pictureOverlap = 26;

/** A part of the drawing that opens something, in the drawing's own coordinates. */
export type PictureSpot = {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  onPress: () => void;
};

export type PictureProps = {
  palette: PicturePalette;
  /** A way back, above the title. */
  lead?: ReactNode;
  /** What the drawing says, as a sentence. It is the page's heading. */
  title: string;
  /** "small" for a title that only names the big number under it. */
  titleSize?: "small" | undefined;
  /** One big number under the title, already formatted. */
  figure?: string | undefined;
  detail?: ReactNode;
  /** Buttons under the words, on the sky. */
  actions?: ReactNode;
  /** The drawing, `artHeight` tall on a 390-wide canvas, its bottom edge the bottom of the sky. */
  art: ReactNode | ((height: number) => ReactNode);
  /** A drawing given as a function can be drawn at any height, so a short phone gets a lower one. */
  artHeight: number;
  /** Everything the drawing shows, in words, when the title and detail don't already say it. */
  artLabel?: string | undefined;
  /** Parts to tap. Their labels are how VoiceOver reads the drawing. */
  spots?: ((height: number) => readonly PictureSpot[]) | undefined;
};

/** The sky, the sentence and the drawing. `PictureScreen` puts it at the top of a page. */
export function Picture({
  palette,
  lead,
  title,
  titleSize,
  figure,
  detail,
  actions,
  art,
  artHeight,
  artLabel,
  spots,
  inset = 0,
}: PictureProps & { inset?: number }) {
  const id = useId().replace(/:/g, "");
  const { width, height: windowHeight } = useWindowDimensions();
  const scale = Math.min(width / pictureWidth, 1.4);
  const drawn = typeof art === "function";
  // Keeps the tabs under the drawing above the round button on a 667-point-high phone.
  const canvas = drawn && windowHeight < 700 ? Math.round(artHeight * 0.64) : artHeight;
  return (
    <View style={{ paddingTop: inset + 16 }}>
      {/* A pull shows more sky, not a strip of page above it. */}
      <View
        style={{
          position: "absolute",
          top: -800,
          left: 0,
          right: 0,
          height: 801,
          backgroundColor: palette.top,
        }}
      />
      <View
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={StyleSheet.absoluteFill}
      >
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 10 10">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              {[
                { offset: 0, color: palette.top },
                ...(palette.middle ? [{ offset: 0.62, color: palette.middle }] : []),
                { offset: 1, color: palette.bottom },
              ].map((stop) => (
                <Stop key={stop.offset} offset={stop.offset} stopColor={stop.color} />
              ))}
            </LinearGradient>
          </Defs>
          <Rect width="10" height="10" fill={`url(#${id})`} />
        </Svg>
      </View>
      <View style={{ paddingHorizontal: 18 }}>
        {lead}
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.6}
          style={{
            color: palette.ink,
            ...(titleSize === "small"
              ? { fontSize: 16, lineHeight: 20 }
              : { fontSize: 33, lineHeight: 36, fontWeight: "700", letterSpacing: -0.9 }),
          }}
        >
          {title}
        </Text>
        {!!figure && (
          <Text
            maxFontSizeMultiplier={1.4}
            adjustsFontSizeToFit
            numberOfLines={1}
            style={{
              color: palette.ink,
              fontSize: 50,
              lineHeight: 56,
              fontWeight: "700",
              letterSpacing: -2,
              marginTop: titleSize === "small" ? 0 : 8,
              ...tabular,
            }}
          >
            {figure}
          </Text>
        )}
        {!!detail && (
          <Text style={{ color: palette.ink, fontSize: 16, lineHeight: 22, marginTop: 6 }}>
            {detail}
          </Text>
        )}
        {actions}
      </View>
      <View style={{ marginTop: 12 }}>
        <View
          pointerEvents="none"
          accessible={!!artLabel}
          accessibilityRole={artLabel ? "image" : undefined}
          accessibilityLabel={artLabel}
          accessibilityElementsHidden={!artLabel}
          importantForAccessibility={artLabel ? "yes" : "no-hide-descendants"}
          style={{ alignItems: "center" }}
        >
          <Svg
            width={width}
            height={canvas * scale}
            viewBox={`0 0 ${pictureWidth} ${canvas}`}
            preserveAspectRatio={width / pictureWidth > scale ? "none" : "xMidYMax meet"}
          >
            {drawn ? art(canvas) : art}
          </Svg>
        </View>
        {spots?.(canvas).map((spot) => (
          <Pressable
            key={spot.id}
            accessibilityRole="button"
            accessibilityLabel={spot.label}
            onPress={spot.onPress}
            style={({ pressed }) => ({
              position: "absolute",
              left: (spot.x * width) / pictureWidth,
              top: spot.y * scale,
              width: (spot.width * width) / pictureWidth,
              height: spot.height * scale,
              borderRadius: 20,
              backgroundColor: pressed ? "rgba(255,255,255,0.12)" : "transparent",
            })}
          />
        ))}
      </View>
    </View>
  );
}
