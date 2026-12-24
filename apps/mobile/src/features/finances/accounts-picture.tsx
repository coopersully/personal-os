import { Pressable, Text, View } from "react-native";
import { G, Path, Rect, Text as SvgText } from "react-native-svg";
import { Icon, type IconName } from "../../components/icons";
import { tabular } from "../../theme";
import { cashBlockHeights, type LayerInput, netWorthLayers, wholeMoney } from "./money-pictures";

export const netWorthArtHeight = 236;
const strata: Record<LayerInput["key"], { fill: string; text: string }> = {
  cash: { fill: "#a9dcd3", text: "#07252f" },
  investing: { fill: "#2c7f8e", text: "#ffffff" },
  retirement: { fill: "#1d5f73", text: "#ffffff" },
  other: { fill: "#174b5c", text: "#ffffff" },
  missing: { fill: "#164959", text: "#ffffff" },
};

/** What is owned lies in layers above the ground over time; what is owed is below it. */
export function NetWorthLayers({
  layers,
  owed,
  owedLabel = "Owed",
  at,
  currency,
  height = netWorthArtHeight,
}: {
  /** From the top of the stack down. */
  layers: readonly LayerInput[];
  owed: { amount: number; values?: readonly number[] | undefined };
  owedLabel?: string;
  /** Where each value falls from left to right, 0 to 1. */
  at?: readonly number[] | undefined;
  currency?: string | null | undefined;
  height?: number;
}) {
  const drawing = netWorthLayers(layers, owed, height, at);
  if (!drawing) return null;
  const { ground } = drawing;
  const below = `${owedLabel}, below ground ${wholeMoney(-owed.amount, currency)}`;
  const words = (layer: LayerInput) =>
    layer.key === "missing"
      ? `${layer.label}, not counted`
      : `${layer.label} ${wholeMoney(layer.amount, currency)}`;
  return (
    <G>
      <Rect x={0} y={ground} width={390} height={height - ground} fill="#061d25" />
      {drawing.layers.map((layer) => (
        <G key={layer.key}>
          <Path d={layer.path} fill={strata[layer.key].fill} />
          <Path d={layer.edge} fill="none" stroke="#ffffff" strokeOpacity={0.2} />
          {layer.written && (
            <SvgText
              x={372}
              y={layer.labelY}
              textAnchor="end"
              fontSize={14}
              fontWeight="600"
              fill={strata[layer.key].text}
            >
              {words(layer)}
            </SvgText>
          )}
        </G>
      ))}
      {drawing.owed && (
        <>
          <Path d={drawing.owed.path} fill="#e0a080" />
          <SvgText
            x={372}
            y={drawing.owed.labelY}
            textAnchor="end"
            fontSize={13}
            fontWeight={drawing.owed.inside ? "600" : "500"}
            fill={drawing.owed.inside ? "#3b1a08" : "#ffffff"}
          >
            {below}
          </SvgText>
        </>
      )}
    </G>
  );
}

const blockColors = [
  { fill: "#157a49", text: "#ffffff" },
  { fill: "#c9f5d9", text: "#0c3626" },
  { fill: "#ffd98a", text: "#3b2a00" },
  { fill: "#8fd3ab", text: "#0c3626" },
  { fill: "#dcefe0", text: "#202024" },
] as const;
const noShare = { fill: "#e4e3e0", text: "#202024" } as const;

export type CashBlock = {
  id: string;
  name: string;
  detail: string;
  /** Null when the balance can't be read; the block then keeps the smallest height. */
  amount: number | null;
  value: string;
  icon: IconName;
};
/** Each account is a block as tall as its share of the cash, the largest at the top. */
export function CashBlocks({
  blocks,
  onOpen,
}: {
  blocks: readonly CashBlock[];
  onOpen: (id: string) => void;
}) {
  const ranked = [...blocks].sort((a, b) => (b.amount ?? -Infinity) - (a.amount ?? -Infinity));
  const heights = cashBlockHeights(ranked.map((block) => block.amount ?? 0));
  return (
    <View style={{ gap: 8 }}>
      {ranked.map((block, index) => {
        // An amount that isn't known, or isn't there, has no share to show in color.
        const color = (block.amount ?? 0) > 0 ? blockColors[index % blockColors.length] : noShare;
        return (
          <Pressable
            key={block.id}
            accessibilityRole="button"
            accessibilityLabel={`${block.name}, ${block.value}, ${block.detail}`}
            onPress={() => onOpen(block.id)}
            style={({ pressed }) => ({
              minHeight: heights[index],
              borderRadius: 20,
              borderCurve: "continuous",
              backgroundColor: color.fill,
              paddingHorizontal: 16,
              paddingVertical: 12,
              flexDirection: "row",
              alignItems: (heights[index] ?? 0) > 150 ? "flex-start" : "center",
              gap: 12,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Icon name={block.icon} size={20} color={color.text} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ color: color.text, fontSize: 16, fontWeight: "600" }}>
                {block.name}
              </Text>
              <Text style={{ color: color.text, fontSize: 13, lineHeight: 18 }}>
                {block.detail}
              </Text>
            </View>
            <Text style={{ color: color.text, fontSize: 18, fontWeight: "700", ...tabular }}>
              {block.value}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
