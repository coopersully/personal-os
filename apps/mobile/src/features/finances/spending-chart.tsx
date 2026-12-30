import { spendingBinAmount } from "@personal-os/client-features/finance";
import type { FinanceSpendingDashboard } from "@personal-os/domain";
import { useState } from "react";
import { Text, View } from "react-native";
import { useTheme, workspaceColor } from "../../theme";
import { formatMoney } from "./presentation";
import { binLabel, type SpendingBin, spendingBinStatus, spendingTrendBins } from "./spending-math";

export const binValue = (bin: SpendingBin) =>
  spendingBinAmount(bin) === null ? "Unavailable" : formatMoney(bin.netCents / 100, "USD");

/** Never spend more than a third of a bar's slot on spacing. */
export function spendingBarGap(width: number, count: number) {
  return count ? Math.min(6, Math.floor(width / (3 * count))) : 0;
}

export function SpendingChart({ dashboard }: { dashboard: FinanceSpendingDashboard }) {
  if (!dashboard.snapshot.bins.length) return null;
  const { bins, grain } = spendingTrendBins(dashboard);
  return <SpendingBars bins={bins} summary weekdays={grain === "Daily" && bins.length <= 7} />;
}

/** Use identical calendar intervals and coverage for the preview and the full trend. */
export function SpendingBars({
  bins,
  summary,
  weekdays,
}: {
  bins: readonly SpendingBin[];
  summary?: boolean;
  weekdays?: boolean;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const height = summary ? 72 : 96;
  const scale = Math.max(1, ...bins.map((bin) => Math.abs(bin.netCents)));
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        gap: spendingBarGap(width, bins.length),
        paddingTop: summary ? 12 : 0,
      }}
      accessibilityLabel="Spending over time"
    >
      {bins.map((bin) => (
        <View
          key={bin.date}
          testID={summary ? "spending-bar" : "trend-bar"}
          accessible
          accessibilityLabel={`${binLabel(bin)}: ${binValue(bin)}, ${spendingBinStatus(bin)}`}
          style={{ flex: 1, minWidth: 0, alignItems: "center", gap: 8 }}
        >
          <View
            style={{
              height,
              justifyContent: "flex-end",
              width: "100%",
              maxWidth: summary ? 32 : 40,
            }}
          >
            <View
              style={{
                height: bin.future ? 2 : Math.max(3, (Math.abs(bin.netCents) / scale) * height),
                borderRadius: 4,
                backgroundColor: bin.netCents < 0 ? t.information : workspaceColor(t, "finances"),
                opacity: bin.future
                  ? 0.15
                  : bin.provisional || bin.coverage !== "complete"
                    ? 0.6
                    : 1,
              }}
            />
          </View>
          {weekdays && (
            <Text style={{ fontSize: 12, color: t.secondary }}>
              {new Date(`${bin.date}T12:00:00Z`).toLocaleDateString(undefined, {
                weekday: "narrow",
                timeZone: "UTC",
              })}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}
