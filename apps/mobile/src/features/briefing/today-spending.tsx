import { type FinanceSpendingGroup, spendingGroupColor } from "@personal-os/domain";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { CardOptions, SpendingSegment } from "../../components/dashboard-ui";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { budgetPace, categoryLabel } from "../finances/category-presentation";
import { formatMoney } from "../finances/presentation";
import { BriefCard } from "./brief-card";
import type { useTodayData } from "./live-data";

export function TodaySpending({
  data,
  timezone,
}: {
  data: ReturnType<typeof useTodayData>;
  timezone: string;
}) {
  const t = useTheme();
  const [period, setPeriod] = useState<"month" | "week">("month");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const query = data[period];
  const report = query?.data;
  const available = report && report.source.freshness !== "unavailable";
  const groups = available
    ? report.groups.filter((g) => g.netCents !== 0).sort((a, b) => b.netCents - a.netCents)
    : [];
  const ledger = data.month?.data?.monthlyBudget;
  const totals =
    ledger?.state === "qualified" &&
    ledger.month === data.range?.from.slice(0, 7) &&
    ledger.coverage === "complete"
      ? ledger.totals
      : null;
  const incomplete = report?.snapshot.bins.filter((bin) => bin.coverage !== "complete") ?? [];
  const onlyToday = incomplete.length === 1 && incomplete[0]?.date === data.range?.from;
  const coverageLabel = !available
    ? null
    : query.isError
      ? "Refresh failed"
      : report.currency.unsupported.length
        ? "USD accounts only"
        : report.source.freshness === "stale"
          ? "Last sync out of date"
          : report.snapshot.coverage !== "complete"
            ? onlyToday
              ? null
              : "Some dates lack account history"
            : null;
  const money = (cents: number) => formatMoney(cents / 100, "USD");
  const limits = (data.budgets.data ?? []).filter(
    ({ budget }) => budget.month === data.range?.from.slice(0, 7),
  );
  const wholeBudget = !!totals && totals.budgetCents > 0;
  const monthlyLimit = wholeBudget
    ? totals.budgetCents
    : limits.reduce((sum, { budget }) => sum + Math.round(budget.limit * 100), 0);
  const categories = new Set(
    limits.map(({ budget }) => categoryLabel(budget.category).toLowerCase()),
  );
  const categorySpend =
    period === "month"
      ? limits.reduce((sum, entry) => sum + Math.round(entry.spent * 100), 0)
      : groups
          .filter((g) => categories.has(categoryLabel(g.label).toLowerCase()))
          .reduce((sum, g) => sum + g.netCents, 0);
  const used = wholeBudget
    ? period === "month"
      ? totals.usedCents
      : (report?.snapshot.netCents ?? 0)
    : categorySpend;
  const monthStart = new Date((data.range?.from.slice(0, 7) ?? "1970-01") + "-01T12:00:00Z");
  const days = new Date(
    Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const limit = period === "month" ? monthlyLimit : Math.round((monthlyLimit * 7) / days);
  const percent = available && limit > 0 ? Math.max(0, Math.round((100 * used) / limit)) : null;
  const budgets = limits
    .map(({ budget, spent }) => ({
      name: categoryLabel(budget.category),
      pace: budgetPace(spent, budget.limit, timezone, data.now),
    }))
    .filter((b) => b.pace !== "unknown");
  const issue = budgets.find((b) => b.pace === "over") ?? budgets.find((b) => b.pace === "high");
  const pace = totals
    ? budgetPace(totals.usedCents, totals.budgetCents, timezone, data.now)
    : "unknown";
  const monthlyStatus =
    pace === "unknown" ? (issue?.pace ?? (budgets.length ? "normal" : "unknown")) : pace;
  // Today queries spending from Monday through the account's current local date.
  const localWeekday = new Date(`${data.range?.from}T12:00:00Z`).getUTCDay() || 7;
  const weeklyStatus =
    limit <= 0
      ? "unknown"
      : used > limit
        ? "over"
        : used / limit > localWeekday / 7
          ? "high"
          : "normal";
  const budgetStatus = period === "week" ? weeklyStatus : monthlyStatus;
  const badge =
    budgetStatus === "over"
      ? "Over budget"
      : budgetStatus === "high"
        ? "Ahead of pace"
        : budgetStatus === "normal"
          ? "On track"
          : null;
  const badgeColor = budgetStatus === "normal" ? workspaceColor(t, "finances") : t.warning;
  const basisLabel =
    (period === "month" ? "Monthly budget" : "Est. weekly budget") +
    (wholeBudget ? "" : " · budgeted categories");
  const row = (group: FinanceSpendingGroup) => (
    <View
      key={group.id}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 }}
    >
      <View
        style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: spendingGroupColor(group) }}
      />
      <Text style={{ flex: 1, color: t.ink, fontSize: 14 }}>{group.label}</Text>
      <Text style={{ color: t.ink, fontVariant: ["tabular-nums"] }}>{money(group.netCents)}</Text>
    </View>
  );
  return (
    <BriefCard
      title="Spending"
      headerControl={
        <View
          style={{
            flexDirection: "row",
            alignSelf: "flex-start",
            padding: 2,
            borderRadius: 8,
            backgroundColor: t.canvas,
          }}
        >
          {(["week", "month"] as const).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={value === "week" ? "This week" : "This month"}
              accessibilityState={{ selected: period === value }}
              onPress={() => setPeriod(value)}
              style={{
                paddingHorizontal: 7,
                height: 24,
                justifyContent: "center",
                borderRadius: 6,
                backgroundColor: period === value ? t.surface : "transparent",
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  color: period === value ? t.ink : t.secondary,
                  fontWeight: period === value ? "600" : "400",
                }}
              >
                {value === "week" ? "Week" : "Month"}
              </Text>
            </Pressable>
          ))}
        </View>
      }
      disclosureLabel="Show breakdown"
      details={groups.length > 0 ? <View>{groups.map(row)}</View> : undefined}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <View
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 6,
          }}
        >
          <Text
            style={{ color: t.ink, fontSize: 30, fontWeight: "600", fontVariant: ["tabular-nums"] }}
          >
            {available
              ? money(report.snapshot.netCents)
              : query?.isPending
                ? "Loading…"
                : "Spending unavailable"}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            {badge && available && (
              <View
                accessibilityLabel={
                  badge + (period === "week" ? " · weekly budget pace" : " · monthly budget pace")
                }
                style={{
                  borderRadius: 99,
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  backgroundColor: badgeColor + "20",
                }}
              >
                <Text style={{ color: badgeColor, fontSize: 11, fontWeight: "600" }}>{badge}</Text>
              </View>
            )}
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => setDetailsOpen(true)}
          accessibilityLabel={
            percent === null
              ? "Budget details: unavailable"
              : `Budget details: ${percent}% of ${basisLabel}, ${money(used)} of ${money(limit)}`
          }
          style={{ width: 60, height: 60, alignItems: "center", justifyContent: "center" }}
        >
          <Svg width={60} height={60} style={{ position: "absolute" }}>
            <Circle cx={30} cy={30} r={26} stroke={t.line} strokeWidth={5} fill="none" />
            {percent !== null && percent > 0 && (
              <Circle
                cx={30}
                cy={30}
                r={26}
                stroke={percent > 100 ? t.destructive : workspaceColor(t, "finances")}
                strokeWidth={5}
                fill="none"
                strokeDasharray={2 * Math.PI * 26}
                strokeDashoffset={2 * Math.PI * 26 * (1 - Math.min(percent, 100) / 100)}
                transform="rotate(-90 30 30)"
                strokeLinecap="round"
              />
            )}
          </Svg>
          <Text style={{ fontSize: 14, fontWeight: "600", color: t.ink }}>
            {percent === null ? "—" : percent + "%"}
          </Text>
        </Pressable>
      </View>
      {detailsOpen && (
        <CardOptions
          title="Budget calculation"
          description={basisLabel}
          close={() => setDetailsOpen(false)}
        >
          <Text style={{ color: t.ink }}>
            {percent === null
              ? "Budget unavailable"
              : money(used) + " spent ÷ " + money(limit) + " budget = " + percent + "%"}
          </Text>
          {period === "week" && (
            <Text style={{ color: t.secondary }}>
              Weekly estimate: seven days at this month’s daily budget rate.
            </Text>
          )}
          {coverageLabel && <Text style={{ color: t.secondary }}>{coverageLabel}</Text>}
        </CardOptions>
      )}
      {groups.some((g) => g.netCents > 0) && (
        <View
          style={{
            flexDirection: "row",
            height: 12,
            borderRadius: 6,
            overflow: "hidden",
            gap: 2,
            marginVertical: spacing.xs,
          }}
        >
          {groups
            .filter((g) => g.netCents > 0)
            .map((g) => (
              <SpendingSegment
                key={g.id}
                amount={g.netCents}
                color={spendingGroupColor(g)}
                label={g.label + " · " + money(g.netCents)}
              />
            ))}
        </View>
      )}
      {available && !groups.length && (
        <Text style={{ color: t.secondary }}>No category spending this {period}.</Text>
      )}
    </BriefCard>
  );
}
