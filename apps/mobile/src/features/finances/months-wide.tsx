import {
  type FinanceMonth,
  type FinanceMonths,
  financeMonthMoney,
  financeMonthName,
  financeMonthWords,
  financeUsualMonthWords,
  isWellAboveUsualMonth,
} from "@personal-os/domain";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg from "react-native-svg";
import { Sky } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { mixed, tabular, touchTarget, useTheme, withAlpha } from "../../theme";
import { openCharges, useFinanceMonths } from "./months-data";
import { MonthBarsPicture, monthTone } from "./months-picture";
import { chosenMonth, monthColumns, shortMonth } from "./months-shapes";
import { FinanceScreen, ReadState } from "./ui";

const white = "#ffffff";
const chartHeight = 330;
/** The chart and the words stand side by side from here. */
const sideBySide = 860;

function Hero({
  view,
  item,
  onPick,
}: {
  view: FinanceMonths;
  item: FinanceMonth | null;
  onPick: (month: string | null) => void;
}) {
  const [width, setWidth] = useState(0);
  const wide = width >= sideBySide;
  const chart = Math.max(0, wide ? width - 400 : width);
  const words = item ? financeMonthWords(view, item) : financeUsualMonthWords(view);
  const totals = item ? item.totals : (view.average ?? view.months.at(-1)?.totals);
  const canvas = { width: chart, inset: 24, gap: 22 };
  const figure = (label: string, cents: number, color: string) => (
    <View key={label} style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
        <Text style={{ color: white, fontSize: 14 }}>{label}</Text>
      </View>
      <Text style={{ color: white, fontSize: 25, fontWeight: "700", ...tabular }}>
        {financeMonthMoney(cents)}
      </Text>
    </View>
  );
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ borderRadius: 24, overflow: "hidden", flexDirection: wide ? "row" : "column" }}
    >
      <Sky palette={words.tone === "fog" ? picturePalette.fog : picturePalette.okay} />
      <View style={{ width: wide ? 400 : "100%", padding: 28, paddingBottom: wide ? 28 : 0 }}>
        <Text
          accessibilityRole="header"
          style={{
            color: white,
            fontSize: 34,
            lineHeight: 38,
            fontWeight: "700",
            letterSpacing: -0.9,
          }}
        >
          {words.title}
        </Text>
        <Text style={{ color: white, fontSize: 17, lineHeight: 24, marginTop: 10 }}>
          {words.detail}
        </Text>
        {totals && !!view.history.from && (
          <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
            {figure("In", totals.inCents, white)}
            {figure("Out", totals.outCents, monthTone.out)}
            {totals.keptCents < 0
              ? figure("Over", -totals.keptCents, monthTone.over)
              : figure("Kept", totals.keptCents, monthTone.kept)}
          </View>
        )}
        {item && (
          <Pressable
            accessibilityRole="button"
            onPress={() => onPick(null)}
            style={({ pressed }) => ({
              alignSelf: "flex-start",
              minHeight: touchTarget,
              justifyContent: "center",
              paddingHorizontal: 18,
              borderRadius: touchTarget / 2,
              marginTop: 20,
              backgroundColor: "rgba(255,255,255,0.18)",
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Text style={{ color: white, fontSize: 15, fontWeight: "600" }}>Average</Text>
          </Pressable>
        )}
      </View>
      {chart > 0 && (
        <View style={{ width: chart, height: chartHeight }}>
          {/* The table below says all of this in words. */}
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Svg width={chart} height={chartHeight} viewBox={`0 0 ${chart} ${chartHeight}`}>
              <MonthBarsPicture
                months={view.months}
                picked={item?.month ?? null}
                loading={view.history.loading && !view.average}
                height={chartHeight}
                width={chart}
                wide
              />
            </Svg>
          </View>
          {view.months.length > 1 &&
            monthColumns(view.months, canvas).map((column) => (
              <Pressable
                key={column.month}
                accessibilityRole="button"
                accessibilityLabel={`Show ${financeMonthName(column.month)}`}
                accessibilityState={{ selected: item?.month === column.month }}
                onPress={() => onPick(item?.month === column.month ? null : column.month)}
                style={({ pressed }) => ({
                  position: "absolute",
                  left: column.x - 8,
                  top: 0,
                  width: column.width + 16,
                  height: chartHeight - 20,
                  borderRadius: 16,
                  backgroundColor: pressed ? "rgba(255,255,255,0.1)" : "transparent",
                })}
              />
            ))}
        </View>
      )}
    </View>
  );
}

/** Every month and the average fit the page. Narrower than this, the table scrolls. */
const columnWidths = (width: number, count: number) => {
  const tight = width < 210 + count * 104;
  const nameWidth = tight ? 150 : 210;
  return {
    tight,
    nameWidth,
    cellWidth: tight ? Math.max(68, Math.floor((width - nameWidth) / count)) : 104,
  };
};

type Row = {
  id: string;
  name: string;
  values: (number | null)[];
  average: number | null;
  kind: "total" | "category";
  color?: string;
  signed?: boolean;
  /** Opens the charges behind a month's number. */
  open?: (item: FinanceMonth) => void;
};

function rowsOf(view: FinanceMonths): Row[] {
  const { months, average } = view;
  const of = (read: (item: FinanceMonth) => number | null | undefined) =>
    months.map((item) => (item.totals ? (read(item) ?? null) : null));
  const names = new Map(
    [...(average?.categories ?? []), ...months.flatMap((item) => item.categories)].map((row) => [
      row.id,
      row.name,
    ]),
  );
  const categories = [...names].map(([id, name]): Row => {
    const inMonth = (item: FinanceMonth) => item.categories.find((row) => row.id === id);
    return {
      id,
      name,
      kind: "category",
      values: of((item) => inMonth(item)?.cents ?? 0),
      average: average ? (average.categories.find((row) => row.id === id)?.cents ?? 0) : null,
      open: (item) => openCharges(view, item, inMonth(item)?.categoryIds ?? []),
    };
  });
  return [
    {
      id: "in",
      name: "In",
      kind: "total",
      values: of((item) => item.totals?.inCents),
      average: average?.inCents ?? null,
    },
    {
      id: "out",
      name: "Out",
      kind: "total",
      color: "out",
      values: of((item) => item.totals?.outCents),
      average: average?.outCents ?? null,
      open: (item) => openCharges(view, item),
    },
    ...categories.filter((row) => row.values.some((value) => value)),
    {
      id: "kept",
      name: "Kept",
      kind: "total",
      color: "kept",
      values: of((item) => item.totals?.keptCents),
      average: average?.keptCents ?? null,
    },
    // Months before the first recorded balance have no change to show.
    ...(months.some((item) => item.netWorth)
      ? [
          {
            id: "worth",
            name: "Net worth",
            kind: "total" as const,
            signed: true,
            values: of((item) => item.netWorth?.changeCents),
            average: average?.netWorth?.changeCents ?? null,
          },
        ]
      : []),
  ];
}

/** Every month beside the others, down to each category. */
function MonthsTable({
  view,
  item,
  onPick,
}: {
  view: FinanceMonths;
  item: FinanceMonth | null;
  onPick: (month: string | null) => void;
}) {
  const t = useTheme();
  const { months } = view;
  const [width, setWidth] = useState(0);
  const { tight, nameWidth, cellWidth } = columnWidths(
    width || 1280,
    months.length + (view.average ? 1 : 0),
  );
  const line = { borderTopWidth: 1, borderTopColor: t.line };
  const marked = mixed(t.surface, t.finances, 0.12);
  const column = { flexGrow: 1, flexBasis: cellWidth, minWidth: cellWidth } as const;
  const cell = {
    minHeight: 40,
    justifyContent: "center",
    alignItems: "flex-end",
    paddingHorizontal: tight ? 6 : 12,
  } as const;
  const name = {
    width: nameWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 16,
    minHeight: 40,
  } as const;
  const text = { fontSize: tight ? 13 : 15, color: t.ink, ...tabular } as const;
  return (
    <ScrollView
      horizontal
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      contentContainerStyle={{ minWidth: "100%" }}
      style={{ borderRadius: 20, backgroundColor: t.surface }}
    >
      <View role="table" aria-label="Every month" style={{ flexGrow: 1, paddingVertical: 6 }}>
        <View role="row" style={{ flexDirection: "row" }}>
          <View role="columnheader" aria-label="Category" style={name} />
          {months.map((month) => {
            const picked = item?.month === month.month;
            return (
              <View key={month.month} role="columnheader" style={column}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Show ${financeMonthName(month.month)}`}
                  accessibilityState={{ selected: picked }}
                  onPress={() => onPick(picked ? null : month.month)}
                  style={{ ...cell, backgroundColor: picked ? marked : undefined }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      color: picked ? t.ink : t.secondary,
                      fontWeight: picked ? "700" : "500",
                    }}
                  >
                    {`${shortMonth(month.month)}${month.state === "current" ? " so far" : ""}`}
                  </Text>
                </Pressable>
              </View>
            );
          })}
          {view.average && (
            <View role="columnheader" style={{ ...column, ...cell }}>
              <Text style={{ fontSize: 14, color: t.ink, fontWeight: "600" }}>Average</Text>
            </View>
          )}
        </View>
        {rowsOf(view).map((row) => {
          const total = row.kind === "total";
          const color =
            row.color === "out" ? t.finances : row.color === "kept" ? "#e0a62f" : undefined;
          return (
            <View key={row.id} role="row" style={{ flexDirection: "row", ...line }}>
              <View role="rowheader" style={{ ...name, paddingLeft: total ? 16 : tight ? 24 : 34 }}>
                {color && (
                  <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: color }} />
                )}
                <Text
                  numberOfLines={1}
                  style={{ ...text, flexShrink: 1, fontWeight: total ? "600" : "400" }}
                >
                  {row.name}
                </Text>
              </View>
              {months.map((month, index) => {
                const value = row.values[index] ?? null;
                const high =
                  !total &&
                  value !== null &&
                  row.average !== null &&
                  month.state === "finished" &&
                  isWellAboveUsualMonth(value, row.average);
                const { open } = row;
                const body = (
                  <Text
                    style={{
                      ...text,
                      color: value === null || month.state === "current" ? t.secondary : t.ink,
                      fontWeight: total || high ? "700" : "400",
                      ...(high
                        ? {
                            borderRadius: 8,
                            overflow: "hidden",
                            paddingHorizontal: 7,
                            paddingVertical: 3,
                            marginRight: -7,
                            backgroundColor: withAlpha("#e0a62f", 0.36),
                          }
                        : {}),
                    }}
                  >
                    {value === null ? "–" : financeMonthMoney(value, row.signed)}
                  </Text>
                );
                const style = {
                  ...cell,
                  backgroundColor: item?.month === month.month ? marked : undefined,
                };
                return (
                  <View key={month.month} role="cell" style={column}>
                    {open && value ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${row.name} in ${financeMonthName(month.month)}, ${financeMonthMoney(value)}${high ? ", well above usual" : ""}. See the charges`}
                        onPress={() => open(month)}
                        style={({ pressed }) => ({ ...style, opacity: pressed ? 0.6 : 1 })}
                      >
                        {body}
                      </Pressable>
                    ) : (
                      <View style={style}>{body}</View>
                    )}
                  </View>
                );
              })}
              {view.average && (
                <View role="cell" style={{ ...column, ...cell }}>
                  <Text style={{ ...text, fontWeight: "700" }}>
                    {row.average === null ? "–" : financeMonthMoney(row.average, row.signed)}
                  </Text>
                </View>
              )}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** Months in the browser and on the Mac: the picture, and every number under it. */
export function MonthsWide() {
  const { month } = useLocalSearchParams<{ month?: string }>();
  const query = useFinanceMonths();
  const [picked, setPicked] = useState<string | null>(month ?? null);
  const view = query.data;
  const item = chosenMonth(view, picked ?? undefined);
  return (
    <FinanceScreen title="Months" wide>
      <ReadState query={query}>
        {view && (
          <>
            <Hero view={view} item={item} onPick={setPicked} />
            {!!view.history.from && <MonthsTable view={view} item={item} onPick={setPicked} />}
          </>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
