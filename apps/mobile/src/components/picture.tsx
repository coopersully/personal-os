import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { motion, tabular } from "../theme";
import { useLongWait } from "./long-wait";
import { KeyElement, motionIsStill, playMotion } from "./motion";
import type { PicturePalette } from "./picture-palette";
import { Pulse } from "./pulse";

/** Drawings are designed on a 390-point-wide canvas and scale with the phone. */
export const pictureWidth = 390;
/** How far the rounded page below covers the drawing. Keep labels above this band. */
export const pictureOverlap = 26;
/** How much sky a page's drawing takes under its one-line title, the same in every workspace. */
export const summaryArtHeight = 210;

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
  /** What the drawing says, as a sentence. It is the page's heading. Empty when the page has one. */
  title: string;
  /**
   * The page is still loading: bars stand where the words will be, on the page's own sky, and
   * `title` is only what VoiceOver says.
   */
  waiting?: boolean | undefined;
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
  /** The drawing is made of views on the same canvas, for things a glyph or words belong on. */
  views?: boolean | undefined;
  /** How far the drawing starts up behind the words, for a title of one line. */
  tuck?: number | undefined;
  /** Everything the drawing shows, in words, when the title and detail don't already say it. */
  artLabel?: string | undefined;
  /** Parts to tap. Their labels are how VoiceOver reads the drawing. */
  spots?: ((height: number) => readonly PictureSpot[]) | undefined;
};

/** The sky alone, filling whatever it is put in. */
export function Sky({ palette }: { palette: PicturePalette }) {
  const id = useId().replace(/:/g, "");
  return (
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
  );
}

/** The sky from before the drawing was there, clearing away over the new one. */
function FadingSky({ palette, onDone }: { palette: PicturePalette; onDone: () => void }) {
  const [opacity] = useState(() => new Animated.Value(1));
  const done = useRef(onDone);
  done.current = onDone;
  useLayoutEffect(
    () =>
      playMotion(
        Animated.timing(opacity, {
          toValue: 0,
          duration: motion.sky,
          useNativeDriver: true,
        }),
        () => done.current(),
      ),
    [opacity],
  );
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity }]}>
      <Sky palette={palette} />
    </Animated.View>
  );
}

/** Bars as tall as the sentence and the line under it, in the sky's own ink. */
function WaitingWords({ ink, label, figure }: { ink: string; label: string; figure: boolean }) {
  const long = useLongWait();
  const bar = (width: `${number}%`, height: number, marginTop: number, opacity: number) => (
    <View
      key={width}
      style={{
        width,
        height,
        marginTop,
        opacity,
        borderRadius: height / 2,
        backgroundColor: ink,
      }}
    />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={long ? `${label}. Still loading…` : label}
      accessibilityState={{ busy: true }}
    >
      <Pulse>
        {figure
          ? [bar("38%", 14, 3, 0.16), bar("56%", 42, 10, 0.2), bar("70%", 14, 11, 0.14)]
          : [bar("68%", 28, 4, 0.2), bar("48%", 14, 14, 0.14)]}
      </Pulse>
      {/* It takes the place of the space under the bars, so the page doesn't move. */}
      <View style={{ height: 0 }}>
        {long && (
          <Text maxFontSizeMultiplier={1.6} style={{ color: ink, fontSize: 14, marginTop: 10 }}>
            Still loading…
          </Text>
        )}
      </View>
    </View>
  );
}

/** The sky, the sentence and the drawing. `PictureScreen` puts it at the top of a page. */
export function Picture({
  palette,
  lead,
  title,
  waiting = false,
  titleSize,
  figure,
  detail,
  actions,
  art,
  artHeight,
  views = false,
  tuck = 0,
  artLabel,
  spots,
  inset = 0,
  width: artWidth,
}: PictureProps & {
  inset?: number;
  /** The drawing's width, in the middle of the sky. The window's when left out. */
  width?: number;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const width = artWidth ?? windowWidth;
  const scale = Math.min(width / pictureWidth, 1.4);
  // Views keep their proportions and stand in the middle, where a drawing would stretch.
  const viewsLeft = (width - pictureWidth * scale) / 2;
  // Keeps the tabs under the drawing above the round button on a 667-point-high phone.
  const canvas =
    typeof art === "function" && windowHeight < 700 ? Math.round(artHeight * 0.64) : artHeight;
  // Once the page knows what to say, the sky it waited under clears away over the new one.
  const known = !waiting && !!art;
  const [shown, setShown] = useState({ known, palette });
  const [fading, setFading] = useState<PicturePalette | null>(null);
  if (
    shown.known !== known ||
    shown.palette.top !== palette.top ||
    shown.palette.bottom !== palette.bottom
  ) {
    setShown({ known, palette });
    if (known && !shown.known && shown.palette.top !== palette.top && !motionIsStill())
      setFading(shown.palette);
  }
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
      <Sky palette={palette} />
      {fading && <FadingSky palette={fading} onDone={() => setFading(null)} />}
      <View style={{ paddingHorizontal: 18 }}>{lead}</View>
      <KeyElement ready={!waiting} style={{ paddingHorizontal: 18, zIndex: tuck ? 1 : undefined }}>
        {waiting ? (
          <WaitingWords ink={palette.ink} label={title} figure={titleSize === "small"} />
        ) : title ? (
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
        ) : null}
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
          // Capped like the title, so the words under it never grow larger than it.
          <Text
            maxFontSizeMultiplier={1.6}
            style={{ color: palette.ink, fontSize: 16, lineHeight: 22, marginTop: 6 }}
          >
            {detail}
          </Text>
        )}
      </KeyElement>
      {!!actions && <View style={{ paddingHorizontal: 18 }}>{actions}</View>}
      <KeyElement ready={!waiting} style={{ marginTop: 12 - tuck * scale }}>
        <View
          pointerEvents="none"
          accessible={!!artLabel}
          accessibilityRole={artLabel ? "image" : undefined}
          accessibilityLabel={artLabel}
          accessibilityElementsHidden={!artLabel}
          importantForAccessibility={artLabel ? "yes" : "no-hide-descendants"}
          style={{ alignItems: "center" }}
        >
          {views ? (
            <View style={{ width, height: canvas * scale }}>
              <View
                style={{
                  position: "absolute",
                  left: viewsLeft,
                  width: pictureWidth,
                  height: canvas,
                  transform: [{ scale }],
                  transformOrigin: "top left",
                }}
              >
                {typeof art === "function" ? art(canvas) : art}
              </View>
            </View>
          ) : (
            <Svg
              width={width}
              height={canvas * scale}
              viewBox={`0 0 ${pictureWidth} ${canvas}`}
              preserveAspectRatio={width / pictureWidth > scale ? "none" : "xMidYMax meet"}
            >
              {typeof art === "function" ? art(canvas) : art}
            </Svg>
          )}
        </View>
        {spots?.(canvas).map((spot) => (
          <Pressable
            key={spot.id}
            accessibilityRole="button"
            accessibilityLabel={spot.label}
            onPress={spot.onPress}
            style={({ pressed }) => ({
              position: "absolute",
              left: views ? viewsLeft + spot.x * scale : (spot.x * width) / pictureWidth,
              top: spot.y * scale,
              width: views ? spot.width * scale : (spot.width * width) / pictureWidth,
              height: spot.height * scale,
              borderRadius: 20,
              backgroundColor: pressed ? "rgba(255,255,255,0.12)" : "transparent",
            })}
          />
        ))}
      </KeyElement>
    </View>
  );
}
