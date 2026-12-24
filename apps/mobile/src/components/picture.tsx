import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { motion, tabular } from "../theme";
import { Arrived, motionIsStill, playMotion } from "./motion";
import type { PicturePalette } from "./picture-palette";

/** Drawings are designed on a 390-point-wide canvas and scale with the phone. */
export const pictureWidth = 390;
/** How far the rounded page below covers the drawing. Keep labels above this band. */
export const pictureOverlap = 26;

export type PictureProps = {
  palette: PicturePalette;
  /** A way back, above the title. */
  lead?: ReactNode;
  /** What the drawing says, as a sentence. It is the page's heading. */
  title: string;
  /** One big number under the title, already formatted. */
  figure?: string | undefined;
  detail?: ReactNode;
  /** Buttons under the words, on the sky. */
  actions?: ReactNode;
  /** The drawing, `artHeight` tall on a 390-wide canvas, its bottom edge the bottom of the sky. */
  art: ReactNode;
  artHeight: number;
  /** Everything the drawing shows, in words, when the title and detail don't already say it. */
  artLabel?: string | undefined;
};

function Sky({ palette }: { palette: PicturePalette }) {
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

/** The sky, the sentence and the drawing. `PictureScreen` puts it at the top of a page. */
export function Picture({
  palette,
  lead,
  title,
  figure,
  detail,
  actions,
  art,
  artHeight,
  artLabel,
  inset = 0,
}: PictureProps & { inset?: number }) {
  const { width } = useWindowDimensions();
  const scale = Math.min(width / pictureWidth, 1.4);
  // When the drawing takes the place of the plain sky, the sky changes and the new words arrive.
  const drawn = !!art;
  const [shown, setShown] = useState({ drawn, palette });
  const [fading, setFading] = useState<PicturePalette | null>(null);
  const [changes, setChanges] = useState(0);
  if (
    shown.drawn !== drawn ||
    shown.palette.top !== palette.top ||
    shown.palette.bottom !== palette.bottom
  ) {
    setShown({ drawn, palette });
    if (drawn && !shown.drawn && !motionIsStill()) {
      setFading(shown.palette);
      setChanges(changes + 1);
    }
  }
  const Words = changes ? Arrived : View;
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
      <Words key={changes} style={{ paddingHorizontal: 18 }}>
        {lead}
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.6}
          style={{
            color: palette.ink,
            fontSize: 33,
            lineHeight: 36,
            fontWeight: "700",
            letterSpacing: -0.9,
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
              marginTop: 8,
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
      </Words>
      <View
        pointerEvents="none"
        accessible={!!artLabel}
        accessibilityRole={artLabel ? "image" : undefined}
        accessibilityLabel={artLabel}
        accessibilityElementsHidden={!artLabel}
        importantForAccessibility={artLabel ? "yes" : "no-hide-descendants"}
        style={{ alignItems: "center", marginTop: 12 }}
      >
        <Svg
          width={width}
          height={artHeight * scale}
          viewBox={`0 0 ${pictureWidth} ${artHeight}`}
          preserveAspectRatio={width / pictureWidth > scale ? "none" : "xMidYMax meet"}
        >
          {art}
        </Svg>
      </View>
    </View>
  );
}
