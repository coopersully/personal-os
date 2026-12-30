import { useId } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { Icon, type IconName } from "../../components/icons";
import { tabular, withAlpha } from "../../theme";
import { bucketState, smoothPath, spendingClimb, spendingLevel } from "./money-pictures";
import { iconTone, moneyTone } from "./sheet";

/** A bucket's own page has less to say, so its drawing is lower. */
export const spendingArtHeight = 238;
export const bucketArtHeight = 148;
/** Lit at the surface and deep below it. Words in front of it sit on the deep part. */
const water = {
  okay: { glow: "#3fe29a", lit: "#0fa06b", fill: "#12875a", deep: "#06734c" },
  tight: { glow: "#ffc46b", lit: "#d98324", fill: "#ab5a14", deep: "#8a4a10" },
};
const white = "#ffffff";

/** The page fills up with spending from the bottom. The dotted line is an amount to compare it with. */
export function SpendingWater({
  height = spendingArtHeight,
  spent,
  limit,
  usual,
  spentLabel,
  usualLabel,
  tight = false,
}: {
  height?: number;
  spent: number;
  limit: number | null;
  usual: number | null;
  spentLabel: string;
  usualLabel: string;
  tight?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const progress = useDrawing("spending water");
  const level = spendingLevel(height, spent, limit, usual);
  if (!level) return null;
  const { glow, lit, fill, deep } = water[tight ? "tight" : "okay"];
  // The two waves lie either side of the true level.
  const y = level.water - 9;
  const rest = (1 - step(progress, 0, 0.8)) * (height - y);
  const words = step(progress, 0.55, 1);
  return (
    <G>
      <Defs>
        <LinearGradient id={`${id}back`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset={0} stopColor={glow} />
          <Stop offset={1} stopColor={lit} />
        </LinearGradient>
        <LinearGradient id={`${id}front`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset={0} stopColor={fill} />
          <Stop offset={1} stopColor={deep} />
        </LinearGradient>
      </Defs>
      <G transform={`translate(0 ${rest})`}>
        <Path
          d={`M0 ${y - 6} C60 ${y - 26} 110 ${y - 16} 165 ${y - 2} S275 ${y + 14} 325 ${y - 4} S375 ${y - 16} 390 ${y - 12} V${height} H0Z`}
          fill={glow}
          opacity={0.2}
        />
        <Path
          d={`M0 ${y + 8} C50 ${y - 8} 90 ${y - 6} 140 ${y + 6} S250 ${y + 18} 300 ${y + 4} S370 ${y - 6} 390 ${y + 2} V${height} H0Z`}
          fill={`url(#${id}back)`}
          opacity={0.9}
        />
        <Path
          d={`M0 ${y + 16} C70 ${y + 28} 120 ${y + 8} 190 ${y + 10} S320 ${y + 28} 390 ${y + 12} V${height} H0Z`}
          fill={`url(#${id}front)`}
        />
      </G>
      {level.line !== null && (
        <Path
          d={`M0 ${level.line} H390`}
          stroke={white}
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
          fill={white}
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
        fill={white}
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
}: {
  height?: number;
  bins: readonly { netCents: number; future: boolean }[];
  from: string;
  through: string;
}) {
  const id = useId().replace(/:/g, "");
  const climb = spendingClimb(bins, height);
  const today = climb.at(-1);
  // With only a day or two to come, the strip they would leave looks like a drawing cut short.
  const points = today && today.x > 372 ? [...climb.slice(0, -1), { ...today, x: 390 }] : climb;
  const progress = useDrawing(points.length ? "spending climb" : "empty spending climb");
  const last = points.at(-1);
  if (!last) return null;
  const { glow, fill, deep } = water.okay;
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
        {/* The level so far, across the days to come. It has no edge of its own. */}
        <LinearGradient id={`${id}level`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset={0} stopColor={glow} stopOpacity={0} />
          <Stop offset={1} stopColor={glow} stopOpacity={0.3} />
        </LinearGradient>
        <LinearGradient id={`${id}fill`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset={0} stopColor={fill} />
          <Stop offset={1} stopColor={deep} />
        </LinearGradient>
      </Defs>
      {/* The total so far, level across the days still to come. */}
      <Path d={`M0 ${last.y} H390 V${height} H0Z`} fill={`url(#${id}level)`} opacity={words} />
      <Path d={`${line} V${height} H0Z`} fill={`url(#${id}fill)`} {...clip} />
      <Path d={line} fill="none" stroke={glow} strokeWidth={3} strokeLinecap="round" {...clip} />
      {!edge && (
        <Circle
          cx={last.x}
          cy={last.y}
          r={8 * words}
          fill={glow}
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
        fill={white}
      >
        {through}
      </SvgText>
    </G>
  );
}

/** The color a bucket's money fills with: its own, or the next one, so a page isn't all one color. */
export function bucketColor(icon: IconName, place: number, own?: string | null) {
  if (own) return own;
  const tone = iconTone(icon);
  return tone === moneyTone.green ? ownColors[place % ownColors.length] : (vivid[tone] ?? tone);
}
/** White reads on each of these, and on the darker part above the fill. */
const vivid: Partial<Record<string, string>> = {
  [moneyTone.leaf]: "#12804a",
  [moneyTone.brown]: "#c2410c",
  [moneyTone.gold]: "#a65f00",
  [moneyTone.purple]: "#7c3aed",
  [moneyTone.blue]: "#1d63d8",
  [moneyTone.teal]: "#0b7285",
  [moneyTone.gray]: "#5b616b",
  [moneyTone.rose]: "#c2255c",
};
const ownColors = ["#12804a", "#1d63d8", "#7c3aed", "#0b7285", "#c2255c", "#a65f00"] as const;

/** The money used so far, with a soft edge: from the bottom of a tile or the left of a bar. */
function BucketFill({
  share,
  color,
  from,
}: {
  share: number;
  color: string;
  from: "bottom" | "left";
}) {
  const up = from === "bottom";
  // A little stays empty in a full bucket, so its edge still shows.
  const size = `${Math.min(92, share * 100)}%` as const;
  return (
    <View
      testID="bucket-fill"
      pointerEvents="none"
      style={[
        { position: "absolute", left: 0, bottom: 0 },
        up ? { width: "100%", height: size } : { width: size, height: "100%" },
      ]}
    >
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Path
          d={
            up
              ? "M0 12 C24 -3 40 0 56 10 S87 19 100 6 V100 H0Z"
              : "M0 0 H95 C102 18 92 40 97 60 S95 88 97 100 H0Z"
          }
          fill={color}
        />
      </Svg>
    </View>
  );
}

/** The bucket's color, deeper where no money has gone yet. */
function BucketGround({
  share,
  color,
  from,
}: {
  share: number | null;
  color: string;
  from: "bottom" | "left";
}) {
  return (
    <>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(color, 0.72) }]}
      />
      {!!share && <BucketFill share={share} color={color} from={from} />}
    </>
  );
}

/** What needs a look before the money runs out. Amber is only ever this. */
function BucketNote({ children }: { children: string }) {
  return (
    <View
      style={{
        backgroundColor: "#ffd98a",
        borderRadius: 9,
        paddingHorizontal: 8,
        paddingVertical: 2,
      }}
    >
      <Text
        maxFontSizeMultiplier={1.4}
        style={{ color: "#5e2a08", fontSize: 12, fontWeight: "700" }}
      >
        {children}
      </Text>
    </View>
  );
}

const bucketBox = {
  overflow: "hidden",
  borderRadius: 20,
  borderCurve: "continuous",
  backgroundColor: "#000000",
} as const;

type Bucket = {
  name: string;
  icon: IconName;
  color: string;
  spent: number;
  limit: number | null;
  onPress?: (() => void) | undefined;
};

/** One bucket, filled as far as its money is used. */
export function BucketTile({
  name,
  icon,
  color,
  spent,
  limit,
  share = null,
  onPress,
}: Bucket & {
  /** Its part of all spending, drawn only when no bucket has a limit. */
  share?: number | null;
}) {
  const { fill, note, label } = bucketState(spent, limit, share);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, label, note].filter(Boolean).join(", ")}
      accessibilityHint={onPress ? "Shows what it was spent on" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        ...bucketBox,
        width: "48.5%",
        minHeight: 112,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <BucketGround share={fill} color={color} from="bottom" />
      <View style={{ flex: 1, paddingHorizontal: 14, paddingVertical: 12, gap: 14 }}>
        <View
          style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
        >
          <Icon name={icon} size={20} color={white} />
          {note && <BucketNote>{note}</BucketNote>}
        </View>
        <View style={{ marginTop: "auto" }}>
          <Text numberOfLines={2} style={{ color: white, fontSize: 15, fontWeight: "600" }}>
            {name}
          </Text>
          <Text style={{ color: white, fontSize: 14, ...tabular }}>{label}</Text>
        </View>
      </View>
    </Pressable>
  );
}

/** The same bucket across the page, for a list of them all. */
export function BucketBar({
  name,
  icon,
  color,
  spent,
  limit,
  detail,
  accessibilityHint,
  onPress,
}: Bucket & { detail: string; accessibilityHint?: string }) {
  const { fill, note } = bucketState(spent, limit);
  const body = (
    <>
      <BucketGround share={fill} color={color} from="left" />
      <Icon name={icon} size={22} color={white} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: white, fontSize: 16, lineHeight: 21, fontWeight: "600" }}>
          {name}
        </Text>
        <Text style={{ color: white, fontSize: 14, lineHeight: 19, ...tabular }}>{detail}</Text>
      </View>
      {note && <BucketNote>{note}</BucketNote>}
    </>
  );
  const box = {
    ...bucketBox,
    minHeight: 74,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
  } as const;
  if (!onPress)
    return (
      <View accessible style={box}>
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, detail, note].filter(Boolean).join(", ")}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => ({ ...box, opacity: pressed ? 0.8 : 1 })}
    >
      {body}
    </Pressable>
  );
}
