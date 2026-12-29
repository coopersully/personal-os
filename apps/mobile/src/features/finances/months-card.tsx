import { type FinanceMonths, financeAboutMoney, financeUsualMonthWords } from "@personal-os/domain";
import { useState } from "react";
import { Text, View } from "react-native";
import Svg, { G, Rect } from "react-native-svg";
import { Chevron } from "../../components/chevron";
import { RowPressable } from "../../components/row-pressable";
import { useTheme } from "../../theme";
import { openMonths } from "./months-data";
import { isMonthUnknown } from "./months-shapes";
import { SheetSection } from "./sheet";

const height = 84;
const gold = "#e0a62f";

/** The same bars as the page it opens, without words. */
function MiniBars({ months, width }: { months: FinanceMonths["months"]; width: number }) {
  const t = useTheme();
  const gap = 8;
  const size = Math.min(56, (width - gap * (months.length - 1)) / months.length);
  const most = Math.max(
    1,
    ...months.flatMap((item) =>
      isMonthUnknown(item) || !item.totals ? [] : [item.totals.inCents, item.totals.outCents],
    ),
  );
  const tall = (cents: number) => (Math.max(0, cents) / most) * height;
  return (
    <Svg width={width} height={height}>
      {months.map((item, index) => {
        const x = index * (size + gap);
        if (isMonthUnknown(item) || !item.totals)
          return (
            <Rect
              key={item.month}
              x={x + 1}
              y={height * 0.4}
              width={size - 2}
              height={height * 0.6 - 1}
              rx={4}
              fill="none"
              stroke={t.secondary}
              strokeWidth={1.4}
              strokeDasharray="3 4"
            />
          );
        const { inCents, outCents } = item.totals;
        const low = tall(Math.min(inCents, outCents));
        const above = tall(Math.max(inCents, outCents)) - low - 2;
        return (
          <G key={item.month} opacity={item.state === "current" ? 0.45 : 1}>
            <Rect x={x} y={height - low} width={size} height={low} rx={4} fill={t.finances} />
            {above > 0 && (
              <Rect
                x={x}
                y={height - low - 2 - above}
                width={size}
                height={above}
                rx={Math.min(4, above / 2)}
                fill={outCents > inCents ? "#f2a950" : gold}
              />
            )}
          </G>
        );
      })}
    </Svg>
  );
}

/** Overview's one card about months. It opens the page behind it. */
export function UsualMonthCard({ view }: { view: FinanceMonths | undefined }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  // Until a bank has sent anything there is no month to talk about.
  if (!view?.history.from) return null;
  const words = financeUsualMonthWords(view);
  const detail = view.average
    ? `${financeAboutMoney(view.average.inCents)} in, ${financeAboutMoney(view.average.outCents)} out`
    : words.detail;
  return (
    <SheetSection title="A usual month">
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={`${words.title}. ${detail}`}
        accessibilityHint="Shows every month"
        onPress={() => openMonths()}
        style={({ pressed }) => ({
          borderRadius: 20,
          paddingHorizontal: 18,
          paddingVertical: 16,
          gap: 12,
          backgroundColor: pressed ? t.pressed : t.surface,
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: t.ink, fontSize: 17, lineHeight: 22, fontWeight: "600" }}>
              {words.title}
            </Text>
            <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 19 }}>{detail}</Text>
          </View>
          <Chevron direction="right" size="button" color={t.secondary} />
        </View>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ height }}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        >
          {width > 0 && <MiniBars months={view.months} width={width} />}
        </View>
      </RowPressable>
    </SheetSection>
  );
}
