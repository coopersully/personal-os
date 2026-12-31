import Svg, { Circle, G, Path, Rect } from "react-native-svg";
import { useTheme } from "../theme";

// The app mark from apps/web/public/icon.svg: a tile with the italic n. Light mode draws an ink
// tile with a canvas-colored n; dark mode inverts it, because both colors are theme roles.
const GLYPH =
  "M375.54 14Q328.95 14 316.53 -19.18Q304.12 -52.35 325.59 -116.18L403.29 -345.7Q414.29 -379.7 405.24 -399.2Q396.18 -418.7 368.77 -418.7Q345.65 -418.7 318.86 -404.73Q292.06 -390.76 266.42 -366.94Q240.77 -343.11 220.74 -313.5Q200.72 -283.88 189.72 -252.29L106.19 0H12.7L127.41 -342.82Q141.41 -384.12 133.41 -399.47Q125.41 -414.82 89.41 -414.82H68.41L76.59 -441.77L244.48 -444.77L204.89 -306.59L200.83 -323.53Q242.24 -386.77 297.95 -421.27Q353.66 -455.77 413.42 -455.77Q472.25 -455.77 491.34 -421.26Q510.43 -386.76 488.37 -321.58L409.67 -87.06Q399.67 -57.89 402.49 -42.27Q405.31 -26.65 418.02 -26.65Q433.13 -26.65 451.96 -43.65Q470.78 -60.65 487.37 -91.65L508.72 -78.18Q457.61 14 375.54 14Z";
// Where icon.svg places the glyph on its 512 tile: its 497 by 470 box, fitted to 292 by 238 at
// (110, 137) and centered.
const GLYPH_PLACEMENT = "translate(130.16 137) scale(0.50638) translate(-12 456)";

/**
 * The nohmi mark at any size. It stands in for a person's picture wherever the app shows "you",
 * and draws the launch screen. `inverted` swaps the tile and the n for the opposite theme.
 */
export function NohmiMark({
  size,
  inverted = false,
  tile,
  ink,
}: {
  size: number;
  inverted?: boolean;
  /** Fixed colors, on a ground that is the same in the light and the dark theme. */
  tile?: string;
  ink?: string;
}) {
  const t = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512">
      <Rect width={512} height={512} rx={116} fill={tile ?? (inverted ? t.canvas : t.ink)} />
      <G transform={GLYPH_PLACEMENT}>
        <Path d={GLYPH} fill={ink ?? (inverted ? t.ink : t.canvas)} />
      </G>
    </Svg>
  );
}

/**
 * The account avatar. People have no pictures, so "you" is a round avatar carrying the n in
 * the secondary color: the brand stays present without shouting the full app tile.
 */
export function NohmiAvatar({ size }: { size: number }) {
  const t = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512">
      <Circle cx={256} cy={256} r={250} fill={t.surface} stroke={t.line} strokeWidth={12} />
      <G transform={GLYPH_PLACEMENT}>
        <Path d={GLYPH} fill={t.secondary} />
      </G>
    </Svg>
  );
}
