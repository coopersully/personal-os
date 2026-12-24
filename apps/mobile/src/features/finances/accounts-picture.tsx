import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { G, Path, Rect, Text as SvgText } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { tabular } from "../../theme";
import { cashBlockHeights, type LayerInput, netWorthLayers, wholeMoney } from "./money-pictures";

export const netWorthArtHeight = 236;
const strata: Record<LayerInput["key"], { fill: string; text: string }> = {
  cash: { fill: "#a9dcd3", text: "#07252f" },
  investing: { fill: "#2e7d8c", text: "#ffffff" },
  retirement: { fill: "#1d5f73", text: "#ffffff" },
  other: { fill: "#174b5c", text: "#ffffff" },
};

/**
 * What is owned lies in layers above the ground, today's amounts only; what is owed is below. Both
 * grow out of the ground.
 */
export function NetWorthLayers({
  layers,
  owed,
  currency,
  height = netWorthArtHeight,
}: {
  /** From the top of the stack down. */
  layers: readonly LayerInput[];
  owed: number;
  currency?: string | null | undefined;
  height?: number;
}) {
  const progress = useDrawing();
  const drawing = netWorthLayers(layers, owed, height);
  if (!drawing) return null;
  const { ground } = drawing;
  const grown = step(progress, 0, 0.8);
  const words = step(progress, 0.6, 1);
  const up = (y: number) => ground - (ground - y) * grown;
  const say = (layer: LayerInput) => `${layer.label} ${wholeMoney(layer.amount, currency)}`;
  const below = `Owed, below ground ${wholeMoney(-owed, currency)}`;
  return (
    <G>
      <Rect x={0} y={ground} width={390} height={height - ground} fill="#061d25" />
      {drawing.layers.map((layer) => (
        <G key={layer.key}>
          {/* The half point under each layer hides the seam between two antialiased edges. */}
          <Rect
            x={0}
            y={up(layer.y)}
            width={390}
            height={layer.height * grown + 0.5}
            fill={strata[layer.key].fill}
          />
          <Rect x={0} y={up(layer.y)} width={390} height={1.5} fill="#ffffff" opacity={0.28} />
          {layer.written && (
            <SvgText
              x={372}
              y={layer.y + layer.height / 2 + 5}
              textAnchor="end"
              fontSize={14}
              fontWeight="600"
              opacity={words}
              fill={strata[layer.key].text}
            >
              {say(layer)}
            </SvgText>
          )}
        </G>
      ))}
      {drawing.owed && (
        <>
          <Path
            d={`M0 ${ground} H390 V${ground + drawing.owed.height * grown} H0Z`}
            fill="#e0a080"
          />
          <SvgText
            x={372}
            y={drawing.owed.labelY}
            textAnchor="end"
            fontSize={13}
            opacity={words}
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
  leading: ReactNode;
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
  const all = ranked.reduce((sum, block) => sum + Math.max(0, block.amount ?? 0), 0);
  const heights = cashBlockHeights(ranked.map((block) => block.amount ?? 0));
  return (
    <View style={{ gap: 8 }}>
      {ranked.map((block, index) => {
        // An amount that isn't known, or isn't there, has no share to show in color.
        const color = (block.amount ?? 0) > 0 ? blockColors[index % blockColors.length] : noShare;
        const part = (block.amount ?? 0) / all;
        const share =
          part > 0 && part < 1
            ? `${part < 0.01 ? "Under 1" : Math.round(part * 100)}% of this cash`
            : null;
        const detail = [share, block.detail].filter(Boolean).join(" · ");
        return (
          <Pressable
            key={block.id}
            accessibilityRole="button"
            accessibilityLabel={`${block.name}, ${block.value}, ${detail}`}
            onPress={() => onOpen(block.id)}
            style={({ pressed }) => ({
              minHeight: heights[index],
              borderRadius: 20,
              borderCurve: "continuous",
              backgroundColor: color.fill,
              paddingHorizontal: 16,
              paddingVertical: 12,
              flexDirection: "row",
              alignItems: heights[index] > 110 ? "flex-start" : "center",
              gap: 12,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            {block.leading}
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ color: color.text, fontSize: 16, fontWeight: "600" }}>
                {block.name}
              </Text>
              <Text style={{ color: color.text, fontSize: 13, lineHeight: 18 }}>{detail}</Text>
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
