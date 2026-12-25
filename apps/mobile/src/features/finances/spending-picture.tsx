import { useId } from "react";
import { Pressable, Text, View } from "react-native";
import { Circle, ClipPath, Defs, G, Path, Rect, Text as SvgText } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { Icon, type IconName } from "../../components/icons";
import { tabular, useTheme, withAlpha } from "../../theme";
import { bucketState, smoothPath, spendingClimb, spendingLevel } from "./money-pictures";

/** A bucket's own page has less to say, so its drawing is lower. */
export const spendingArtHeight = 238;
export const bucketArtHeight = 148;
const amber = "#a85a12";
const colors = (dark: boolean, tight: boolean) => ({
  fill: tight ? amber : dark ? "#1c8450" : "#157a49",
  ink: dark ? "#ffffff" : "#202024",
});

/** The page fills up with spending from the bottom. The dotted line is an amount to compare it with. */
export function SpendingWater({
  height = spendingArtHeight,
  spent,
  limit,
  usual,
  spentLabel,
  usualLabel,
  tight = false,
  dark = false,
}: {
  height?: number;
  spent: number;
  limit: number | null;
  usual: number | null;
  spentLabel: string;
  usualLabel: string;
  tight?: boolean;
  dark?: boolean;
}) {
  const progress = useDrawing("spending water");
  const level = spendingLevel(height, spent, limit, usual);
  if (!level) return null;
  const { fill, ink } = colors(dark, tight);
  // The two waves lie either side of the true level.
  const y = level.water - 9;
  const rest = (1 - step(progress, 0, 0.8)) * (height - y);
  const words = step(progress, 0.55, 1);
  const under = level.line !== null && level.line >= level.water + 10;
  return (
    <G>
      <G transform={`translate(0 ${rest})`}>
        <Path
          d={`M0 ${y + 8} C50 ${y - 8} 90 ${y - 6} 140 ${y + 6} S250 ${y + 18} 300 ${y + 4} S370 ${y - 6} 390 ${y + 2} V${height} H0Z`}
          fill={fill}
          opacity={0.45}
        />
        <Path
          d={`M0 ${y + 16} C70 ${y + 28} 120 ${y + 8} 190 ${y + 10} S320 ${y + 28} 390 ${y + 12} V${height} H0Z`}
          fill={fill}
        />
      </G>
      {level.line !== null && (
        <Path
          d={`M0 ${level.line} H390`}
          stroke={under ? "#ffffff" : ink}
          strokeWidth={2}
          strokeDasharray="2 7"
          opacity={words}
          strokeLinecap="round"
        />
      )}
      {level.lineLabel && (
        <SvgText
          x={372}
          y={level.lineLabel.y}
          opacity={words}
          textAnchor="end"
          fontSize={13}
          fontWeight="600"
          fill={level.lineLabel.under ? "#ffffff" : ink}
        >
          {usualLabel}
        </SvgText>
      )}
      <SvgText
        x={18}
        y={level.spentLabel.y}
        opacity={words}
        fontSize={16}
        fontWeight="600"
        fill={level.spentLabel.under ? "#ffffff" : ink}
      >
        {spentLabel}
      </SvgText>
    </G>
  );
}

/** With nothing to compare against, the page still fills day by day as spending adds up. */
export function SpendingClimb({
  height = spendingArtHeight,
  bins,
  from,
  through,
  dark = false,
}: {
  height?: number;
  bins: readonly { netCents: number; future: boolean }[];
  from: string;
  through: string;
  dark?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const points = spendingClimb(bins, height);
  const progress = useDrawing(points.length ? "spending climb" : "empty spending climb");
  const last = points.at(-1);
  if (!last) return null;
  const { fill, ink } = colors(dark, false);
  const line = smoothPath(points);
  const clip = progress < 1 ? { clipPath: `url(#${id})` } : {};
  const words = step(progress, 0.65, 1);
  const edge = last.x > 372;
  // Early in the period there is no room to write on the climb, so the day stands beside it.
  const beside = last.x < 150;
  return (
    <G>
      <Defs>
        <ClipPath id={id}>
          <Rect width={last.x * step(progress, 0, 0.9)} height={height} />
        </ClipPath>
      </Defs>
      {/* The total so far, level across the days still to come. */}
      <Path d={`M0 ${last.y} H390 V${height} H0Z`} fill={fill} opacity={0.25 * words} />
      <Path d={`${line} V${height} H0Z`} fill={fill} {...clip} />
      {!edge && (
        <Circle
          cx={last.x}
          cy={last.y}
          r={8 * words}
          fill={fill}
          stroke="#ffffff"
          strokeWidth={3 * words}
        />
      )}
      {!beside && from !== through && (
        <SvgText
          x={18}
          y={height - 42}
          opacity={words}
          fontSize={13}
          fontWeight="600"
          fill="#ffffff"
        >
          {from}
        </SvgText>
      )}
      <SvgText
        x={beside ? last.x + 14 : Math.min(372, last.x - 12)}
        y={height - 42}
        opacity={words}
        textAnchor={beside ? "start" : "end"}
        fontSize={13}
        fontWeight="600"
        fill={beside ? ink : "#ffffff"}
      >
        {through}
      </SvgText>
    </G>
  );
}

/** One bucket, filled as far as its money is used. Only a nearly empty one turns amber. */
export function BucketTile({
  name,
  icon,
  spent,
  limit,
  share = null,
  onPress,
}: {
  name: string;
  icon: IconName;
  spent: number;
  limit: number | null;
  /** Its part of all spending, drawn only when no bucket has a limit. */
  share?: number | null;
  onPress?: () => void;
}) {
  const t = useTheme();
  const { fill, tight, note, label } = bucketState(spent, limit, share);
  const color = colors(t.dark, tight).fill;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, label, note].filter(Boolean).join(", ")}
      accessibilityHint={onPress ? "Shows what it was spent on" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        width: "48.5%",
        minHeight: 112,
        borderRadius: 20,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: t.surface,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {!!fill && (
        <View
          testID="bucket-fill"
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            // A little of the tile stays empty above a full bucket, so its edge still shows.
            height: `${Math.min(92, fill * 100)}%`,
            borderTopWidth: 3,
            borderTopColor: color,
            // Pale enough for the words in front of it.
            backgroundColor: withAlpha(color, t.dark ? 0.45 : 0.3),
          }}
        />
      )}
      <View style={{ flex: 1, paddingHorizontal: 14, paddingVertical: 12, gap: 14 }}>
        <View
          style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
        >
          <Icon name={icon} size={19} color={t.ink} />
          {note && <Text style={{ color: t.ink, fontSize: 12.5, fontWeight: "700" }}>{note}</Text>}
        </View>
        <View style={{ marginTop: "auto" }}>
          <Text numberOfLines={2} style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>
            {name}
          </Text>
          <Text style={{ color: t.ink, fontSize: 14, ...tabular }}>{label}</Text>
        </View>
      </View>
    </Pressable>
  );
}
